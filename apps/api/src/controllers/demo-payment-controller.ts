import { randomBytes, randomUUID } from "node:crypto";
import { BookingStatus, DemoPaymentMethod, DemoPaymentStatus, EventStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import type { Request, Response } from "express";
import { demoPaymentsEnabled } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../shared/async-handler.js";
import { HttpError } from "../shared/http-error.js";

const paySchema = z.object({
  eventId: z.string().uuid(),
  ticketTierId: z.string().uuid().optional(),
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
    const available = Math.min(tier?.availableSeats ?? eventLock.available_seats, eventLock.available_seats);
    if (available < input.tickets) throw new HttpError(409, "INSUFFICIENT_INVENTORY", "There are not enough tickets available for that option.");
    const unitPrice = tier?.price ?? eventLock.ticket_price;
    const amount = new Prisma.Decimal(unitPrice).mul(input.tickets);
    const successful = input.outcome === "SUCCESS";
    const bookingStatus = successful ? BookingStatus.CONFIRMED : input.outcome === "FAILED" ? BookingStatus.FAILED : BookingStatus.CANCELLED;
    const paymentStatus = successful ? DemoPaymentStatus.SUCCESS : input.outcome === "FAILED" ? DemoPaymentStatus.FAILED : DemoPaymentStatus.CANCELLED;

    if (successful) {
      await tx.event.update({ where: { id: input.eventId }, data: { availableSeats: { decrement: input.tickets } } });
      if (tier) await tx.ticketTier.update({ where: { id: tier.id }, data: { availableSeats: { decrement: input.tickets } } });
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
    const issuedTickets = successful
      ? Array.from({ length: input.tickets }, () => ({ id: randomUUID(), token: randomBytes(32).toString("base64url"), status: "ACTIVE" as const }))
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
