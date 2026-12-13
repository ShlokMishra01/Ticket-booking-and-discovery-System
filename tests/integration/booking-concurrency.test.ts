import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { prisma } from "../../apps/api/src/db/prisma.js";
import { PrismaBookingRepository } from "../../apps/api/src/repositories/prisma-booking-repository.js";

const dbSuite = process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;
const repository = new PrismaBookingRepository();
const createdEvents: string[] = [];
const createdUsers: string[] = [];
const fixedNow = new Date("2026-12-13T00:00:00.000Z");

dbSuite("PostgreSQL booking transactions", () => {
  afterEach(async () => {
    if (createdEvents.length) {
      await prisma.booking.deleteMany({ where: { eventId: { in: createdEvents } } });
      await prisma.event.deleteMany({ where: { id: { in: createdEvents } } });
      createdEvents.length = 0;
    }
    if (createdUsers.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUsers } } });
      createdUsers.length = 0;
    }
  });

  afterAll(async () => prisma.$disconnect());

  it("allows only five of twenty simultaneous one-seat bookings", async () => {
    const event = await createEvent(5);
    const users = await createUsers(20);
    const results = await Promise.all(users.map((userId) => repository.reserve({
      eventId: event.id,
      userId,
      tickets: 1,
      now: fixedNow,
    })));

    expect(results.filter((result) => result.ok)).toHaveLength(5);
    expect(results.filter((result) => !result.ok && result.reason === "INSUFFICIENT_INVENTORY")).toHaveLength(15);
    const [storedEvent, bookingCount] = await Promise.all([
      prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
      prisma.booking.count({ where: { eventId: event.id, status: "CONFIRMED" } }),
    ]);
    expect(storedEvent.availableSeats).toBe(0);
    expect(bookingCount).toBe(5);
  });

  it("rolls back the inventory decrement if booking creation fails", async () => {
    const event = await createEvent(3);
    const missingUserId = randomUUID();

    await expect(repository.reserve({
      eventId: event.id,
      userId: missingUserId,
      tickets: 2,
      now: fixedNow,
    })).rejects.toBeDefined();

    const storedEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(storedEvent.availableSeats).toBe(3);
    expect(await prisma.booking.count({ where: { eventId: event.id } })).toBe(0);
  });

  it("restores inventory once under concurrent cancellation and enforces booking ownership", async () => {
    const event = await createEvent(1);
    const [ownerId, otherUserId] = await createUsers(2);
    const reservation = await repository.reserve({ eventId: event.id, userId: ownerId!, tickets: 1, now: fixedNow });
    expect(reservation.ok).toBe(true);
    if (!reservation.ok) throw new Error("Fixture reservation failed.");

    const crossUser = await repository.cancel({ bookingId: reservation.booking.id, userId: otherUserId!, now: fixedNow });
    expect(crossUser).toEqual({ ok: false, reason: "BOOKING_NOT_FOUND" });

    const cancellations = await Promise.all(Array.from({ length: 20 }, () => repository.cancel({
      bookingId: reservation.booking.id,
      userId: ownerId!,
      now: fixedNow,
    })));
    expect(cancellations.filter((result) => result.ok)).toHaveLength(1);
    expect(cancellations.filter((result) => !result.ok && result.reason === "NOT_CANCELLABLE")).toHaveLength(19);
    const storedEvent = await prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: reservation.booking.id } });
    expect(storedEvent.availableSeats).toBe(1);
    expect(booking.status).toBe("CANCELLED");
  });
});

async function createEvent(seats: number) {
  const event = await prisma.event.create({
    data: {
      code: `TDD-${randomUUID()}`,
      name: "Integration test event",
      description: "A temporary database integration fixture.",
      category: "test",
      venueName: "Test Hall",
      venueAddress: "1 Test Road",
      city: "Test City",
      country: "Test Country",
      timezone: "UTC",
      latitude: 0,
      longitude: 0,
      startsAt: new Date("2030-01-01T12:00:00.000Z"),
      endsAt: new Date("2030-01-01T15:00:00.000Z"),
      ticketPrice: "25.00",
      totalSeats: seats,
      availableSeats: seats,
    },
  });
  createdEvents.push(event.id);
  return event;
}

async function createUsers(count: number) {
  const ids = Array.from({ length: count }, () => randomUUID());
  await prisma.user.createMany({
    data: ids.map((id, index) => ({
      id,
      email: `tdd-${id}@example.test`,
      name: `TDD User ${index + 1}`,
      passwordHash: "test-only-digest",
    })),
  });
  createdUsers.push(...ids);
  return ids;
}
