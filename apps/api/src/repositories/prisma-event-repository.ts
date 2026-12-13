import { EventStatus, Prisma, type Event } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import type { CreateEventInput, EventSearchFilters, UpdateEventInput } from "../schemas/event-schemas.js";
import { EventCodeConflictError, type EventRepository, type EventSearchResult, type RemoveEventResult } from "../services/event-service.js";

export class PrismaEventRepository implements EventRepository {
  async create(input: CreateEventInput): Promise<Event> {
    try {
      return await prisma.event.create({
        data: { ...input, availableSeats: input.totalSeats, status: EventStatus.PUBLISHED },
      });
    } catch (error) {
      if (isUniqueConflict(error)) throw new EventCodeConflictError();
      throw error;
    }
  }

  async search(filters: EventSearchFilters, now: Date, includeInactive = false): Promise<EventSearchResult> {
    const conditions: Prisma.Sql[] = [];
    if (!includeInactive) {
      conditions.push(Prisma.sql`status = 'PUBLISHED'`);
      conditions.push(Prisma.sql`starts_at > ${now}`);
    }
    if (filters.q) {
      const query = `%${escapeLike(filters.q)}%`;
      conditions.push(Prisma.sql`(name ILIKE ${query} ESCAPE '\\' OR venue_name ILIKE ${query} ESCAPE '\\')`);
    }
    if (filters.name) conditions.push(Prisma.sql`name ILIKE ${`%${escapeLike(filters.name)}%`} ESCAPE '\\'`);
    if (filters.venue) conditions.push(Prisma.sql`venue_name ILIKE ${`%${escapeLike(filters.venue)}%`} ESCAPE '\\'`);
    if (filters.category) conditions.push(Prisma.sql`LOWER(category) = LOWER(${filters.category})`);
    if (filters.city) conditions.push(Prisma.sql`city ILIKE ${`%${escapeLike(filters.city)}%`} ESCAPE '\\'`);
    if (filters.sourceType) conditions.push(Prisma.sql`source_type = ${filters.sourceType}::"EventSourceType"`);
    if (filters.from) conditions.push(Prisma.sql`starts_at >= ${filters.from}`);
    if (filters.to) conditions.push(Prisma.sql`starts_at <= ${filters.to}`);
    if (filters.minPrice !== undefined) conditions.push(Prisma.sql`ticket_price >= ${filters.minPrice}`);
    if (filters.maxPrice !== undefined) conditions.push(Prisma.sql`ticket_price <= ${filters.maxPrice}`);

    if (filters.west !== undefined && filters.east !== undefined && filters.south !== undefined && filters.north !== undefined) {
      const lonCond = filters.west <= filters.east
        ? Prisma.sql`longitude BETWEEN ${filters.west} AND ${filters.east}`
        : Prisma.sql`(longitude >= ${filters.west} OR longitude <= ${filters.east})`;
      const boundsCond = Prisma.sql`(latitude BETWEEN ${filters.south} AND ${filters.north} AND ${lonCond})`;
      if (filters.city || filters.q) {
        conditions.push(Prisma.sql`(${boundsCond} OR has_verified_coordinates = false)`);
      } else {
        conditions.push(boundsCond);
      }
    }

    if (filters.latitude !== undefined && filters.longitude !== undefined && filters.radiusKm !== undefined) {
      const latDelta = filters.radiusKm / 111.32;
      const minLat = Math.max(-90, filters.latitude - latDelta);
      const maxLat = Math.min(90, filters.latitude + latDelta);
      conditions.push(Prisma.sql`latitude BETWEEN ${minLat} AND ${maxLat}`);
      const longitudeScale = Math.max(Math.cos((filters.latitude * Math.PI) / 180), 0.01);
      const lonDelta = Math.min(180, filters.radiusKm / (111.32 * longitudeScale));
      if (lonDelta < 180) {
        const minLon = filters.longitude - lonDelta;
        const maxLon = filters.longitude + lonDelta;
        if (minLon < -180) conditions.push(Prisma.sql`(longitude >= ${minLon + 360} OR longitude <= ${maxLon})`);
        else if (maxLon > 180) conditions.push(Prisma.sql`(longitude >= ${minLon} OR longitude <= ${maxLon - 360})`);
        else conditions.push(Prisma.sql`longitude BETWEEN ${minLon} AND ${maxLon}`);
      }
      conditions.push(Prisma.sql`
        6371 * acos(LEAST(1.0, GREATEST(-1.0,
          sin(radians(${filters.latitude})) * sin(radians(latitude)) +
          cos(radians(${filters.latitude})) * cos(radians(latitude)) *
          cos(radians(longitude) - radians(${filters.longitude}))
        ))) <= ${filters.radiusKm}
      `);
    }

    if (conditions.length === 0) conditions.push(Prisma.sql`TRUE`);

    const where = Prisma.join(conditions, " AND ");
    const offset = (filters.page - 1) * filters.limit;
    const [events, countRows] = await Promise.all([
      prisma.$queryRaw<Event[]>(Prisma.sql`
        SELECT
          id, code, name, description, category,
          venue_name AS "venueName", venue_address AS "venueAddress",
          city, country, timezone, latitude, longitude,
          starts_at AS "startsAt", ends_at AS "endsAt",
          ticket_price AS "ticketPrice", total_seats AS "totalSeats",
          available_seats AS "availableSeats", status,
          image_url AS "imageUrl", organizer_name AS "organizerName",
          cancellation_policy AS "cancellationPolicy", is_demo AS "isDemo",
          source_type AS "sourceType", external_url AS "externalUrl",
          ticket_url AS "ticketUrl", locality, price_max AS "priceMax",
          is_price_estimated AS "isPriceEstimated", ticket_options AS "ticketOptions",
          seating_preview_layout AS "seatingPreviewLayout",
          verification_status AS "verificationStatus", venue_layout_type AS "venueLayoutType",
          price_known AS "priceKnown", has_verified_coordinates AS "hasVerifiedCoordinates",
          last_seen_at AS "lastSeenAt", last_verified_at AS "lastVerifiedAt",
          created_at AS "createdAt", updated_at AS "updatedAt"
        FROM events WHERE ${where}
        ORDER BY starts_at ASC, id ASC
        LIMIT ${filters.limit} OFFSET ${offset}
      `),
      prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`SELECT COUNT(*) AS total FROM events WHERE ${where}`),
    ]);
    return { events, total: Number(countRows[0]?.total ?? 0n) };
  }

  find(idOrCode: string): Promise<(Event & { ticketTiers: Array<{ id: string; name: string; price: Prisma.Decimal; totalSeats: number; availableSeats: number }> }) | null> {
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return prisma.event.findFirst({
      where: uuidPattern.test(idOrCode)
        ? { OR: [{ id: idOrCode }, { code: idOrCode }] }
        : { code: idOrCode },
      include: {
        ticketTiers: { orderBy: { price: "asc" } },
        source: { select: { name: true, url: true, lastSyncedAt: true } },
      },
    });
  }

  async update(id: string, input: UpdateEventInput): Promise<Event | null> {
    try {
      return await prisma.event.update({ where: { id }, data: input });
    } catch (error) {
      if (isUniqueConflict(error)) throw new EventCodeConflictError();
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return null;
      throw error;
    }
  }

  async remove(id: string): Promise<RemoveEventResult> {
    try {
      return await prisma.$transaction(async (tx) => {
        const [event] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM events WHERE id = ${id}::uuid FOR UPDATE
        `;
        if (!event) return "not-found";
        if (await tx.booking.count({ where: { eventId: id } })) return "has-bookings";
        await tx.event.delete({ where: { id } });
        return "deleted";
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return "not-found";
      throw error;
    }
  }

  async addSeats(id: string, seats: number): Promise<Event | null> {
    try {
      return await prisma.event.update({
        where: { id },
        data: { totalSeats: { increment: seats }, availableSeats: { increment: seats } },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return null;
      throw error;
    }
  }
}

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
