import { BookingStatus, DemoPaymentStatus, Prisma, TicketStatus } from "@prisma/client";
import { z } from "zod";
import type { Request, Response } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../shared/async-handler.js";

const verificationSchema = z.object({ token: z.string().trim().min(12).max(120) }).strict();

export const verifyTicket = asyncHandler(async (request: Request, response: Response) => {
  const { token } = verificationSchema.parse(request.body);
  const result = await prisma.$transaction(async (tx) => {
    const ticket = await tx.issuedTicket.findUnique({
      where: { token },
      include: {
        booking: {
          include: {
            event: { select: { name: true, city: true, venueName: true, startsAt: true, timezone: true } },
            ticketTier: { select: { name: true } },
            demoPayment: { select: { status: true } },
          },
        },
      },
    });
    if (!ticket) return { status: "INVALID" as const };
    const detail = {
      reference: ticket.booking.id,
      event: ticket.booking.event.name,
      venue: ticket.booking.event.venueName,
      city: ticket.booking.event.city,
      startsAt: ticket.booking.event.startsAt,
      timezone: ticket.booking.event.timezone,
      ticketType: ticket.booking.ticketTier?.name ?? "General admission",
    };
    if (ticket.status === TicketStatus.REFUNDED || ticket.booking.demoPayment?.status === DemoPaymentStatus.REFUNDED) return { status: "REFUNDED" as const, ...detail };
    if (ticket.status === TicketStatus.CHECKED_IN) return { status: "ALREADY_USED" as const, ...detail };
    if (ticket.status === TicketStatus.CANCELLED || ticket.booking.status === BookingStatus.CANCELLED) return { status: "CANCELLED" as const, ...detail };
    if (ticket.booking.status !== BookingStatus.CONFIRMED || ticket.booking.demoPayment?.status !== DemoPaymentStatus.SUCCESS) return { status: "INVALID" as const };

    const changed = await tx.issuedTicket.updateMany({
      where: { id: ticket.id, status: TicketStatus.ACTIVE },
      data: { status: TicketStatus.CHECKED_IN, checkedAt: new Date(), checkedById: request.user!.id },
    });
    if (changed.count !== 1) return { status: "ALREADY_USED" as const, ...detail };
    await tx.ticketCheckIn.create({ data: { ticketId: ticket.id, checkedById: request.user!.id, result: TicketStatus.CHECKED_IN } });
    return { status: "VALID" as const, ...detail };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  response.json({ data: result });
});
