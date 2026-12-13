import { EventSourceType, EventStatus, Prisma, SeatHoldStatus, SeatInventoryStatus, VenueLayoutType } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { HttpError } from "../shared/http-error.js";
import { generateVenueSeats } from "./seat-layout.js";

const HOLD_TTL_MINUTES = 10;
const MAX_SEATS_PER_HOLD = 10;

export async function expireStaleHolds(tx: Prisma.TransactionClient, eventId?: string, now = new Date()) {
  const stale = await tx.seatHold.findMany({
    where: {
      ...(eventId ? { eventId } : {}),
      status: SeatHoldStatus.ACTIVE,
      expiresAt: { lte: now },
    },
    select: { id: true, seatId: true },
  });
  if (stale.length === 0) return 0;

  const holdIds = stale.map((h) => h.id);
  const seatIds = stale.map((h) => h.seatId);

  await tx.seatHold.updateMany({
    where: { id: { in: holdIds }, status: SeatHoldStatus.ACTIVE },
    data: { status: SeatHoldStatus.EXPIRED },
  });

  // Only reset seats back to AVAILABLE if no other active hold exists and seat is still HELD
  await tx.seat.updateMany({
    where: {
      id: { in: seatIds },
      status: SeatInventoryStatus.HELD,
      holds: { none: { status: SeatHoldStatus.ACTIVE, expiresAt: { gt: now } } },
    },
    data: { status: SeatInventoryStatus.AVAILABLE },
  });

  return stale.length;
}

export async function ensureSeatsForEvent(tx: Prisma.TransactionClient, eventId: string) {
  const event = await tx.event.findUnique({
    where: { id: eventId },
    include: { ticketTiers: true },
  });
  if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "This event could not be found.");
  if (event.sourceType === EventSourceType.EXTERNAL || event.venueLayoutType === VenueLayoutType.GENERAL_ADMISSION) {
    return event;
  }
  const existingCount = await tx.seat.count({ where: { eventId } });
  if (existingCount > 0) return event;

  const specs = generateVenueSeats(event.venueLayoutType, event.ticketPrice, event.ticketTiers);
  if (specs.length > 0) {
    await tx.seat.createMany({
      data: specs.map((spec) => ({
        eventId,
        ticketTierId: spec.ticketTierId ?? null,
        section: spec.section,
        rowLabel: spec.rowLabel,
        seatNumber: spec.seatNumber,
        label: spec.label,
        x: spec.x,
        y: spec.y,
        price: spec.price,
        status: SeatInventoryStatus.AVAILABLE,
      })),
      skipDuplicates: true,
    });
  }
  return event;
}

export async function getSeatMap(eventId: string, userId?: string) {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const event = await ensureSeatsForEvent(tx, eventId);
    await expireStaleHolds(tx, eventId, now);

    if (event.sourceType === EventSourceType.EXTERNAL) {
      const previewLayout = event.seatingPreviewLayout ?? VenueLayoutType.AUDITORIUM;
      const previewSpecs = previewLayout === VenueLayoutType.GENERAL_ADMISSION
        ? []
        : generateVenueSeats(previewLayout, event.ticketPrice, event.ticketTiers);
      return {
        eventId: event.id,
        sourceType: event.sourceType,
        externalUrl: event.externalUrl,
        ticketUrl: event.ticketUrl,
        layoutType: previewLayout,
        isPreviewOnly: true,
        seats: previewSpecs.map((spec, index) => ({
          id: `preview-${event.id}-${index}`,
          section: spec.section,
          rowLabel: spec.rowLabel,
          seatNumber: spec.seatNumber,
          label: spec.label,
          x: spec.x,
          y: spec.y,
          price: spec.price.toFixed(2),
          ticketTierId: null,
          status: "AVAILABLE" as const,
          holdId: null,
          holdExpiresAt: null,
        })),
        myHolds: [],
      };
    }

    const seats = await tx.seat.findMany({
      where: { eventId },
      orderBy: [{ section: "asc" }, { y: "asc" }, { x: "asc" }],
    });

    const activeHolds = await tx.seatHold.findMany({
      where: { eventId, status: SeatHoldStatus.ACTIVE, expiresAt: { gt: now } },
      select: { id: true, seatId: true, userId: true, expiresAt: true },
    });
    const holdBySeat = new Map(activeHolds.map((h) => [h.seatId, h]));

    return {
      eventId: event.id,
      sourceType: event.sourceType,
      externalUrl: event.externalUrl,
      ticketUrl: event.ticketUrl,
      layoutType: event.venueLayoutType,
      isPreviewOnly: false,
      seats: seats.map((seat) => {
        const hold = holdBySeat.get(seat.id);
        const heldByMe = Boolean(userId && hold && hold.userId === userId);
        return {
          id: seat.id,
          section: seat.section,
          rowLabel: seat.rowLabel,
          seatNumber: seat.seatNumber,
          label: seat.label,
          x: seat.x,
          y: seat.y,
          price: seat.price.toFixed(2),
          ticketTierId: seat.ticketTierId,
          status: heldByMe ? "MY_HOLD" : seat.status,
          holdId: heldByMe ? hold!.id : null,
          holdExpiresAt: heldByMe ? hold!.expiresAt : null,
        };
      }),
      myHolds: userId
        ? activeHolds
            .filter((h) => h.userId === userId)
            .map((h) => ({ id: h.id, seatId: h.seatId, expiresAt: h.expiresAt }))
        : [],
    };
  });
}

export async function holdSeats(params: { eventId: string; userId: string; seatIds: string[]; now?: Date }) {
  const { eventId, userId, seatIds } = params;
  const now = params.now ?? new Date();
  const uniqueIds = [...new Set(seatIds)];
  if (uniqueIds.length === 0 || uniqueIds.length > MAX_SEATS_PER_HOLD) {
    throw new HttpError(400, "INVALID_SEAT_SELECTION", `Select between 1 and ${MAX_SEATS_PER_HOLD} seats.`);
  }

  return prisma.$transaction(async (tx) => {
    const [event] = await tx.$queryRaw<Array<{ id: string; status: string; starts_at: Date; source_type: string }>>`
      SELECT id, status::text AS status, starts_at, source_type::text AS source_type
      FROM events WHERE id = ${eventId}::uuid FOR UPDATE
    `;
    if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "This event could not be found.");
    if (event.source_type === "EXTERNAL") {
      throw new HttpError(400, "EXTERNAL_EVENT", "External events must be booked on their official source.");
    }
    if (event.status !== EventStatus.PUBLISHED) throw new HttpError(409, "EVENT_UNAVAILABLE", "This event is not available.");
    if (event.starts_at <= now) throw new HttpError(409, "EVENT_STARTED", "This event has already started.");

    await expireStaleHolds(tx, eventId, now);

    // Lock the requested seats in deterministic UUID order to avoid deadlocks
    const sortedIds = [...uniqueIds].sort();
    const lockedSeats = await tx.$queryRaw<Array<{ id: string; status: string; label: string; section: string; price: Prisma.Decimal }>>`
      SELECT id, status::text AS status, label, section, price
      FROM seats
      WHERE event_id = ${eventId}::uuid AND id = ANY(${sortedIds}::uuid[])
      ORDER BY id ASC
      FOR UPDATE
    `;

    if (lockedSeats.length !== sortedIds.length) {
      throw new HttpError(404, "SEAT_NOT_FOUND", "One or more selected seats could not be found.");
    }

    const activeHoldsForSeats = await tx.seatHold.findMany({
      where: { eventId, seatId: { in: sortedIds }, status: SeatHoldStatus.ACTIVE, expiresAt: { gt: now } },
    });
    const holdBySeatId = new Map(activeHoldsForSeats.map((h) => [h.seatId, h]));

    for (const seat of lockedSeats) {
      if (seat.status === SeatInventoryStatus.BOOKED || seat.status === SeatInventoryStatus.BLOCKED) {
        throw new HttpError(409, "SEAT_UNAVAILABLE", `Seat ${seat.label} is no longer available.`);
      }
      const existingHold = holdBySeatId.get(seat.id);
      if (seat.status === SeatInventoryStatus.HELD && (!existingHold || existingHold.userId !== userId)) {
        throw new HttpError(409, "SEAT_HELD", `Seat ${seat.label} is currently held by another guest.`);
      }
    }

    // Release any previous holds by this user for other seats on this event
    const previousUserHolds = await tx.seatHold.findMany({
      where: { eventId, userId, status: SeatHoldStatus.ACTIVE, seatId: { notIn: sortedIds } },
      select: { id: true, seatId: true },
    });
    if (previousUserHolds.length > 0) {
      await tx.seatHold.updateMany({
        where: { id: { in: previousUserHolds.map((h) => h.id) } },
        data: { status: SeatHoldStatus.RELEASED },
      });
      await tx.seat.updateMany({
        where: { id: { in: previousUserHolds.map((h) => h.seatId) }, status: SeatInventoryStatus.HELD },
        data: { status: SeatInventoryStatus.AVAILABLE },
      });
    }

    const expiresAt = new Date(now.getTime() + HOLD_TTL_MINUTES * 60_000);
    const createdOrUpdatedHolds = [];

    for (const seat of lockedSeats) {
      const existing = holdBySeatId.get(seat.id);
      if (existing && existing.userId === userId) {
        const updated = await tx.seatHold.update({
          where: { id: existing.id },
          data: { expiresAt },
        });
        createdOrUpdatedHolds.push(updated);
      } else {
        await tx.seat.update({
          where: { id: seat.id },
          data: { status: SeatInventoryStatus.HELD },
        });
        const created = await tx.seatHold.create({
          data: { eventId, seatId: seat.id, userId, status: SeatHoldStatus.ACTIVE, expiresAt },
        });
        createdOrUpdatedHolds.push(created);
      }
    }

    return {
      eventId,
      expiresAt,
      holds: createdOrUpdatedHolds.map((h) => ({ id: h.id, seatId: h.seatId, expiresAt: h.expiresAt })),
      seats: lockedSeats.map((s) => ({ id: s.id, label: s.label, section: s.section, price: s.price.toFixed(2) })),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

export async function releaseUserHolds(params: { eventId: string; userId: string }) {
  const { eventId, userId } = params;
  return prisma.$transaction(async (tx) => {
    const active = await tx.seatHold.findMany({
      where: { eventId, userId, status: SeatHoldStatus.ACTIVE },
      select: { id: true, seatId: true },
    });
    if (active.length === 0) return { released: 0 };

    await tx.seatHold.updateMany({
      where: { id: { in: active.map((h) => h.id) } },
      data: { status: SeatHoldStatus.RELEASED },
    });
    await tx.seat.updateMany({
      where: { id: { in: active.map((h) => h.seatId) }, status: SeatInventoryStatus.HELD },
      data: { status: SeatInventoryStatus.AVAILABLE },
    });
    return { released: active.length };
  });
}
