import { randomBytes, randomUUID } from "node:crypto";
import { BookingStatus, DemoPaymentMethod, DemoPaymentStatus, EventStatus, Prisma, SeatHoldStatus, SeatInventoryStatus, WaitlistStatus } from "@prisma/client";
import { z } from "zod";
import type { Request, Response } from "express";
import { demoPaymentsEnabled } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { expireStaleHolds } from "../services/seat-service.js";
import { asyncHandler } from "../shared/async-handler.js";
import { HttpError } from "../shared/http-error.js";

const paySchema = z.object({
  eventId: z.string().uuid(),
  ticketTierId: z.string().uuid().optional(),
  seatIds: z.array(z.string().uuid()).min(1).max(10).optional(),
  tickets: z.number().int().min(1).max(10),
  method: z.nativeEnum(DemoPaymentMethod),
  outcome: z.enum(["SUCCESS", "FAILED", "CANCELLED"]),
  idempotencyKey: z.string().min(12).max(100),
}).strict();

export const createDemoPayment = asyncHandler(async (request: Request, response: Response) => {
  if (!demoPaymentsEnabled) throw new HttpError(404, "DEMO_PAYMENTS_DISABLED", "Demo payments are disabled in this environment.");
  const input = paySchema.parse(request.body);
  const userId = request.user!.id;

  const result = await prisma.$transaction(async (tx) => {
    const previous = await tx.demoPayment.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { booking: { include: { issuedTickets: true } } } });
    if (previous) return readIdempotent(previous, input, userId);

    const [eventLock] = await tx.$queryRaw<Array<{ id: string; is_demo: boolean; status: string; starts_at: Date; available_seats: number; ticket_price: Prisma.Decimal }>>`
      SELECT id, is_demo, status::text AS status, starts_at, available_seats, ticket_price
      FROM events WHERE id = ${input.eventId}::uuid FOR UPDATE
    `;
    if (!eventLock) throw new HttpError(404, "EVENT_NOT_FOUND", "This event could not be found.");
    if (!eventLock.is_demo) throw new HttpError(400, "DEMO_ONLY", "Simulated payments are available only for clearly labeled demo events.");
    if (eventLock.status !== EventStatus.PUBLISHED) throw new HttpError(409, "EVENT_UNAVAILABLE", "This event is not available.");
    if (eventLock.starts_at <= new Date()) throw new HttpError(409, "EVENT_STARTED", "This event has already started.");

    const sameKey = await tx.demoPayment.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { booking: { include: { issuedTickets: true } } } });
    if (sameKey) return readIdempotent(sameKey, input, userId);

    const tier = input.ticketTierId
      ? await tx.ticketTier.findFirst({ where: { id: input.ticketTierId, eventId: input.eventId } })
      : null;
    if (input.ticketTierId && !tier) throw new HttpError(404, "TICKET_TIER_NOT_FOUND", "That ticket option is no longer available.");

    const now = new Date();
    const seatIds = input.seatIds ? [...new Set(input.seatIds)].sort() : [];
    if (seatIds.length > 0 && seatIds.length !== input.tickets) {
      throw new HttpError(400, "SEAT_COUNT_MISMATCH", "Ticket count must match the number of selected seats.");
    }

    let lockedSeats: Array<{ id: string; status: string; label: string; section: string; price: Prisma.Decimal; ticket_tier_id: string | null }> = [];
    if (seatIds.length > 0) {
      await expireStaleHolds(tx, input.eventId, now);
      lockedSeats = await tx.$queryRaw<Array<{ id: string; status: string; label: string; section: string; price: Prisma.Decimal; ticket_tier_id: string | null }>>`
        SELECT id, status::text AS status, label, section, price, ticket_tier_id
        FROM seats
        WHERE event_id = ${input.eventId}::uuid AND id = ANY(${seatIds}::uuid[])
        ORDER BY id ASC
        FOR UPDATE
      `;
      if (lockedSeats.length !== seatIds.length) {
        throw new HttpError(404, "SEAT_NOT_FOUND", "One or more selected seats could not be found.");
      }
      const activeHolds = await tx.seatHold.findMany({
        where: { eventId: input.eventId, seatId: { in: seatIds }, status: SeatHoldStatus.ACTIVE, expiresAt: { gt: now } },
      });
      const holdBySeat = new Map(activeHolds.map((h) => [h.seatId, h]));
      for (const seat of lockedSeats) {
        if (seat.status === SeatInventoryStatus.BOOKED || seat.status === SeatInventoryStatus.BLOCKED) {
          throw new HttpError(409, "SEAT_UNAVAILABLE", `Seat ${seat.label} is already booked.`);
        }
        const hold = holdBySeat.get(seat.id);
        if (seat.status === SeatInventoryStatus.HELD && (!hold || hold.userId !== userId)) {
          throw new HttpError(409, "SEAT_HELD", `Seat ${seat.label} is currently held by another guest.`);
        }
      }
    }

    const available = Math.min(tier?.availableSeats ?? eventLock.available_seats, eventLock.available_seats);
    if (available < input.tickets) throw new HttpError(409, "INSUFFICIENT_INVENTORY", "There are not enough tickets available for that option.");
    const amount = lockedSeats.length > 0
      ? lockedSeats.reduce((sum, s) => sum.add(new Prisma.Decimal(s.price)), new Prisma.Decimal(0))
      : new Prisma.Decimal(tier?.price ?? eventLock.ticket_price).mul(input.tickets);
    const unitPrice = lockedSeats.length > 0 ? amount.div(input.tickets) : (tier?.price ?? eventLock.ticket_price);
    const successful = input.outcome === "SUCCESS";
    const bookingStatus = successful ? BookingStatus.CONFIRMED : input.outcome === "FAILED" ? BookingStatus.FAILED : BookingStatus.CANCELLED;
    const paymentStatus = successful ? DemoPaymentStatus.SUCCESS : input.outcome === "FAILED" ? DemoPaymentStatus.FAILED : DemoPaymentStatus.CANCELLED;

    if (successful) {
      await tx.event.update({ where: { id: input.eventId }, data: { availableSeats: { decrement: input.tickets } } });
      if (tier) await tx.ticketTier.update({ where: { id: tier.id }, data: { availableSeats: { decrement: input.tickets } } });
      await tx.waitlistEntry.updateMany({
        where: { eventId: input.eventId, userId, status: WaitlistStatus.OFFERED },
        data: { status: WaitlistStatus.ACCEPTED },
      });
    }
    const booking = await tx.booking.create({
      data: {
        userId, eventId: input.eventId, ticketTierId: tier?.id, tickets: input.tickets,
        unitPriceSnapshot: unitPrice, totalPrice: amount, status: bookingStatus,
      },
    });
    const payment = await tx.demoPayment.create({
      data: { bookingId: booking.id, userId, idempotencyKey: input.idempotencyKey, method: input.method, status: paymentStatus, amount },
    });

    if (lockedSeats.length > 0) {
      if (successful) {
        await tx.seat.updateMany({ where: { id: { in: seatIds } }, data: { status: SeatInventoryStatus.BOOKED } });
        await tx.seatHold.updateMany({
          where: { eventId: input.eventId, seatId: { in: seatIds }, userId, status: SeatHoldStatus.ACTIVE },
          data: { status: SeatHoldStatus.CONVERTED, bookingId: booking.id },
        });
      } else {
        await tx.seatHold.updateMany({
          where: { eventId: input.eventId, seatId: { in: seatIds }, userId, status: SeatHoldStatus.ACTIVE },
          data: { status: SeatHoldStatus.RELEASED },
        });
        await tx.seat.updateMany({
          where: { id: { in: seatIds }, status: SeatInventoryStatus.HELD },
          data: { status: SeatInventoryStatus.AVAILABLE },
        });
      }
    }

    const issuedTickets = successful
      ? Array.from({ length: input.tickets }, (_, idx) => {
          const seat = lockedSeats[idx];
          return {
            id: randomUUID(),
            token: randomBytes(32).toString("base64url"),
            status: "ACTIVE" as const,
            seatId: seat?.id ?? null,
            seatLabel: seat ? `${seat.section} · ${seat.label}` : null,
          };
        })
      : [];
    if (issuedTickets.length) await tx.issuedTicket.createMany({ data: issuedTickets.map((ticket) => ({ ...ticket, bookingId: booking.id })) });
    return {
      bookingId: booking.id, bookingStatus, paymentStatus: payment.status,
      amount: amount.toFixed(2), currency: "INR", tickets: issuedTickets,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

  response.status(result.bookingStatus === BookingStatus.CONFIRMED ? 201 : 200).json({ data: result, demoNotice: "DEMO PAYMENT — NO REAL MONEY IS TRANSFERRED." });
});

function readIdempotent(
  payment: { userId: string; method: DemoPaymentMethod; status: DemoPaymentStatus; amount: Prisma.Decimal; booking: { id: string; eventId: string; ticketTierId: string | null; tickets: number; status: BookingStatus; issuedTickets: Array<{ id: string; token: string; status: string }> } },
  input: z.infer<typeof paySchema>,
  userId: string,
) {
  const expected = input.outcome === "SUCCESS" ? DemoPaymentStatus.SUCCESS : input.outcome === "FAILED" ? DemoPaymentStatus.FAILED : DemoPaymentStatus.CANCELLED;
  if (payment.userId !== userId || payment.method !== input.method || payment.status !== expected
    || payment.booking.eventId !== input.eventId || payment.booking.ticketTierId !== (input.ticketTierId ?? null) || payment.booking.tickets !== input.tickets) {
    throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "This payment key was already used for a different request.");
  }
  if (payment.booking.issuedTickets.length !== (input.outcome === "SUCCESS" ? input.tickets : 0)) {
    throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "This payment key does not match the original ticket selection.");
  }
  return {
    bookingId: payment.booking.id, bookingStatus: payment.booking.status, paymentStatus: payment.status,
    amount: payment.amount.toFixed(2), currency: "INR",
    tickets: payment.booking.issuedTickets.map((ticket) => ({ id: ticket.id, token: ticket.token, status: ticket.status })),
  };
}
