import { BookingStatus, EventStatus, Prisma, SeatInventoryStatus } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import type { ReservationCommand, ReservationGateway, ReservationResult } from "../services/booking-service.js";
import type { CancellationCommand, CancellationGateway, CancellationResult } from "../services/cancellation-service.js";
import { promoteWaitlistForEvent } from "../services/waitlist-service.js";

type LockedEvent = {
  id: string;
  starts_at: Date;
  status: string;
  available_seats: number;
  ticket_price: Prisma.Decimal;
};

export class PrismaBookingRepository implements ReservationGateway, CancellationGateway {
  async listForUser(userId: string): Promise<unknown[]> {
    return prisma.booking.findMany({
      where: { userId },
      orderBy: { bookedAt: "desc" },
      select: {
        id: true,
        eventId: true,
        tickets: true,
        unitPriceSnapshot: true,
        totalPrice: true,
        bookedAt: true,
        status: true,
        ticketTier: { select: { name: true } },
        demoPayment: { select: { status: true, method: true, amount: true } },
        issuedTickets: { select: { id: true, token: true, status: true, seatLabel: true } },
        event: {
          select: {
            code: true,
            name: true,
            venueName: true,
            city: true,
            startsAt: true,
            timezone: true,
            imageUrl: true,
            organizerName: true,
            isDemo: true,
          },
        },
      },
    });
  }

  async reserve(command: ReservationCommand): Promise<ReservationResult> {
    return prisma.$transaction(async (tx) => {
      const [event] = await tx.$queryRaw<LockedEvent[]>`
        SELECT id, starts_at, status::text AS status, available_seats, ticket_price
        FROM events
        WHERE id = ${command.eventId}::uuid
        FOR UPDATE
      `;

      if (!event) return { ok: false, reason: "EVENT_NOT_FOUND" };
      if (new Date(event.starts_at) <= command.now) return { ok: false, reason: "EVENT_STARTED" };
      if (event.status !== EventStatus.PUBLISHED) return { ok: false, reason: "EVENT_UNAVAILABLE" };
      if (event.available_seats < command.tickets) {
        return { ok: false, reason: "INSUFFICIENT_INVENTORY" };
      }

      await tx.event.update({
        where: { id: command.eventId },
        data: { availableSeats: { decrement: command.tickets } },
      });
      const unitPrice = new Prisma.Decimal(event.ticket_price);
      const totalPrice = unitPrice.mul(command.tickets);
      const booking = await tx.booking.create({
        data: {
          userId: command.userId,
          eventId: command.eventId,
          tickets: command.tickets,
          unitPriceSnapshot: unitPrice,
          totalPrice,
        },
        select: { id: true, tickets: true, totalPrice: true },
      });

      return {
        ok: true,
        booking: { id: booking.id, tickets: booking.tickets, totalPrice: booking.totalPrice.toFixed(2) },
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async cancel(command: CancellationCommand): Promise<CancellationResult> {
    return prisma.$transaction(async (tx) => {
      const [ownedBooking] = await tx.$queryRaw<Array<{ event_id: string }>>`
        SELECT event_id
        FROM bookings
        WHERE id = ${command.bookingId}::uuid AND user_id = ${command.userId}::uuid
      `;
      if (!ownedBooking) return { ok: false, reason: "BOOKING_NOT_FOUND" };

      const [event] = await tx.$queryRaw<Array<{ starts_at: Date }>>`
        SELECT starts_at FROM events WHERE id = ${ownedBooking.event_id}::uuid FOR UPDATE
      `;
      if (!event) return { ok: false, reason: "BOOKING_NOT_FOUND" };
      if (new Date(event.starts_at) <= command.now) return { ok: false, reason: "EVENT_STARTED" };

      const [booking] = await tx.$queryRaw<Array<{ id: string; tickets: number; status: string; ticket_tier_id: string | null }>>`
        SELECT id, tickets, status::text AS status, ticket_tier_id
        FROM bookings
        WHERE id = ${command.bookingId}::uuid AND user_id = ${command.userId}::uuid
        FOR UPDATE
      `;
      if (!booking) return { ok: false, reason: "BOOKING_NOT_FOUND" };
      if (booking.status !== BookingStatus.CONFIRMED) return { ok: false, reason: "NOT_CANCELLABLE" };
      if (await tx.issuedTicket.count({ where: { bookingId: booking.id, status: "CHECKED_IN" } })) {
        return { ok: false, reason: "TICKET_ALREADY_CHECKED_IN" };
      }

      await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.CANCELLED } });
      await tx.demoPayment.updateMany({ where: { bookingId: booking.id, status: "SUCCESS" }, data: { status: "REFUNDED" } });
      const ticketsWithSeats = await tx.issuedTicket.findMany({
        where: { bookingId: booking.id, seatId: { not: null } },
        select: { seatId: true },
      });
      await tx.issuedTicket.updateMany({ where: { bookingId: booking.id, status: "ACTIVE" }, data: { status: "REFUNDED" } });
      if (ticketsWithSeats.length > 0) {
        await tx.seat.updateMany({
          where: { id: { in: ticketsWithSeats.map((t) => t.seatId!) }, status: SeatInventoryStatus.BOOKED },
          data: { status: SeatInventoryStatus.AVAILABLE },
        });
      }
      await tx.event.update({
        where: { id: ownedBooking.event_id },
        data: { availableSeats: { increment: booking.tickets } },
      });
      if (booking.ticket_tier_id) {
        await tx.ticketTier.update({ where: { id: booking.ticket_tier_id }, data: { availableSeats: { increment: booking.tickets } } });
      }
      await promoteWaitlistForEvent(tx, ownedBooking.event_id, command.now);
      return { ok: true, bookingId: booking.id, ticketsRestored: booking.tickets };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
}
