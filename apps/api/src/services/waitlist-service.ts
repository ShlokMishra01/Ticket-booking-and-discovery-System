import { randomBytes } from "node:crypto";
import { EventStatus, Prisma, WaitlistStatus } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { HttpError } from "../shared/http-error.js";

const OFFER_TTL_MINUTES = 15;

export async function joinWaitlist(params: { eventId: string; userId: string; requestedSeats: number }) {
  const { eventId, userId, requestedSeats } = params;
  return prisma.$transaction(async (tx) => {
    const [event] = await tx.$queryRaw<Array<{ id: string; status: string; starts_at: Date; available_seats: number; source_type: string }>>`
      SELECT id, status::text AS status, starts_at, available_seats, source_type::text AS source_type
      FROM events WHERE id = ${eventId}::uuid FOR UPDATE
    `;
    if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "This event could not be found.");
    if (event.source_type === "EXTERNAL") throw new HttpError(400, "EXTERNAL_EVENT", "Waitlists are only available for TICKORA-managed events.");
    if (event.status !== EventStatus.PUBLISHED) throw new HttpError(409, "EVENT_UNAVAILABLE", "This event is not available.");
    if (event.starts_at <= new Date()) throw new HttpError(409, "EVENT_STARTED", "This event has already started.");
    if (event.available_seats >= requestedSeats) {
      throw new HttpError(409, "SEATS_AVAILABLE", "Tickets are currently available for direct booking.");
    }

    const existing = await tx.waitlistEntry.findUnique({ where: { eventId_userId: { eventId, userId } } });
    if (existing && (existing.status === WaitlistStatus.WAITING || existing.status === WaitlistStatus.OFFERED)) {
      return existing;
    }

    if (existing) {
      return tx.waitlistEntry.update({
        where: { id: existing.id },
        data: { requestedSeats, status: WaitlistStatus.WAITING, offerToken: null, offerExpiresAt: null },
      });
    }

    return tx.waitlistEntry.create({
      data: { eventId, userId, requestedSeats, status: WaitlistStatus.WAITING },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

export async function getWaitlistStatus(params: { eventId: string; userId: string }) {
  const now = new Date();
  await prisma.waitlistEntry.updateMany({
    where: { eventId: params.eventId, status: WaitlistStatus.OFFERED, offerExpiresAt: { lte: now } },
    data: { status: WaitlistStatus.EXPIRED },
  });

  const entry = await prisma.waitlistEntry.findUnique({
    where: { eventId_userId: { eventId: params.eventId, userId: params.userId } },
  });
  if (!entry || entry.status === WaitlistStatus.CANCELLED || entry.status === WaitlistStatus.EXPIRED) {
    return { inWaitlist: false as const, entry: null, position: null };
  }
  const ahead = entry.status === WaitlistStatus.WAITING
    ? await prisma.waitlistEntry.count({
        where: { eventId: params.eventId, status: WaitlistStatus.WAITING, createdAt: { lt: entry.createdAt } },
      })
    : 0;
  return { inWaitlist: true as const, entry, position: entry.status === WaitlistStatus.WAITING ? ahead + 1 : 0 };
}

export async function leaveWaitlist(params: { eventId: string; userId: string }) {
  const existing = await prisma.waitlistEntry.findUnique({
    where: { eventId_userId: { eventId: params.eventId, userId: params.userId } },
  });
  if (!existing) return { removed: false };
  await prisma.waitlistEntry.update({
    where: { id: existing.id },
    data: { status: WaitlistStatus.CANCELLED, offerToken: null, offerExpiresAt: null },
  });
  return { removed: true };
}

/**
 * Promotes oldest WAITING entries into OFFERED status when seats become available.
 */
export async function promoteWaitlistForEvent(tx: Prisma.TransactionClient, eventId: string, now: Date) {
  await tx.waitlistEntry.updateMany({
    where: { eventId, status: WaitlistStatus.OFFERED, offerExpiresAt: { lte: now } },
    data: { status: WaitlistStatus.EXPIRED },
  });

  const event = await tx.event.findUnique({ where: { id: eventId }, select: { availableSeats: true, status: true, startsAt: true } });
  if (!event || event.status !== EventStatus.PUBLISHED || event.startsAt <= now || event.availableSeats <= 0) {
    return 0;
  }

  let budget = event.availableSeats;
  let promoted = 0;
  const waiting = await tx.waitlistEntry.findMany({
    where: { eventId, status: WaitlistStatus.WAITING },
    orderBy: { createdAt: "asc" },
    take: 20,
  });

  for (const entry of waiting) {
    if (entry.requestedSeats <= budget) {
      await tx.waitlistEntry.update({
        where: { id: entry.id },
        data: {
          status: WaitlistStatus.OFFERED,
          offerToken: randomBytes(18).toString("base64url"),
          offerExpiresAt: new Date(now.getTime() + OFFER_TTL_MINUTES * 60_000),
        },
      });
      budget -= entry.requestedSeats;
      promoted += 1;
      if (budget <= 0) break;
    }
  }
  return promoted;
}
