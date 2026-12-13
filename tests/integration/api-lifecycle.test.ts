import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { app } from "../../apps/api/src/app.js";
import { prisma } from "../../apps/api/src/db/prisma.js";

const dbSuite = process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;
const fixtureEmails: string[] = [];
const fixtureEventIds: string[] = [];

dbSuite("PostgreSQL API lifecycle", () => {
  afterAll(async () => {
    try {
      if (fixtureEventIds.length) {
        await prisma.booking.deleteMany({ where: { eventId: { in: fixtureEventIds } } });
        await prisma.event.deleteMany({ where: { id: { in: fixtureEventIds } } });
      }
      if (fixtureEmails.length) await prisma.user.deleteMany({ where: { email: { in: fixtureEmails } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it("registers and logs in users, manages events, searches, books, enforces ownership, and cancels", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const email = `tickora-${suffix}@example.test`;
    const otherEmail = `tickora-other-${suffix}@example.test`;
    const adminEmail = `tickora-admin-${suffix}@example.test`;
    fixtureEmails.push(email, otherEmail, adminEmail);
    const password = `LocalTest-${suffix}-Password`;
    const hash = await bcrypt.hash(password, 4);
    await prisma.user.create({ data: { email: adminEmail, name: "Fixture Admin", passwordHash: hash, role: "ADMIN" } });

    const customer = request.agent(app);
    const registration = await customer.post("/api/auth/register").send({ email, name: "Fixture Customer", password });
    expect(registration.status).toBe(201);
    expect(registration.body.user.role).toBe("USER");
    expect(registration.headers["set-cookie"]).toEqual(expect.arrayContaining([expect.stringContaining("HttpOnly")]));

    const login = await request.agent(app).post("/api/auth/login").send({ email, password });
    expect(login.status).toBe(200);
    const currentUser = await customer.get("/api/auth/me");
    expect(currentUser.status).toBe(200);
    expect(currentUser.body.user.email).toBe(email);

    const admin = request.agent(app);
    expect((await admin.post("/api/auth/login").send({ email: adminEmail, password })).status).toBe(200);
    const start = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 3_600_000);
    const code = `TDD-${suffix.toUpperCase()}`;
    const created = await admin.post("/api/events").send({
      code, name: "Integration Fixture Concert", description: "Disposable integration fixture.", category: "concert",
      venueName: "Fixture Hall", venueAddress: "1 Test Road", city: "Mumbai", country: "India", timezone: "Asia/Kolkata",
      latitude: 19.076, longitude: 72.8777, startsAt: start.toISOString(), endsAt: end.toISOString(), ticketPrice: 250,
      totalSeats: 2,
    });
    expect(created.status).toBe(201);
    const eventId = created.body.data.id as string;
    fixtureEventIds.push(eventId);

    const updated = await admin.put(`/api/events/${eventId}`).send({ name: "Updated Integration Fixture Concert" });
    expect(updated.status).toBe(200);
    const search = await request(app).get("/api/events").query({ q: "Updated Integration Fixture", city: "Mumbai" });
    expect(search.status).toBe(200);
    expect(search.body.data.map((event: { id: string }) => event.id)).toContain(eventId);

    const other = request.agent(app);
    expect((await other.post("/api/auth/register").send({ email: otherEmail, name: "Other Customer", password })).status).toBe(201);
    const booking = await customer.post(`/api/events/${eventId}/book`).send({ tickets: 1 });
    expect(booking.status).toBe(201);
    const bookingId = booking.body.data.id as string;
    expect((await other.post(`/api/bookings/${bookingId}/cancel`)).status).toBe(404);
    const cancelled = await customer.post(`/api/bookings/${bookingId}/cancel`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.ticketsRestored).toBe(1);
    const eventAfter = await request(app).get(`/api/events/${code}`);
    expect(eventAfter.body.data.availableSeats).toBe(2);

    const deletion = await admin.delete(`/api/events/${eventId}`);
    expect(deletion.status).toBe(409);
    expect(deletion.body.error.code).toBe("EVENT_HAS_BOOKINGS");
  }, 30_000);
});
