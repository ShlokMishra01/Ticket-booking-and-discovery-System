import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { app } from "../../apps/api/src/app.js";
import { prisma } from "../../apps/api/src/db/prisma.js";

const dbSuite = process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;
const eventIds: string[] = [];
const userEmails: string[] = [];

dbSuite("demo payment and ticket lifecycle", () => {
  afterAll(async () => {
    try {
      if (eventIds.length) {
        await prisma.ticketCheckIn.deleteMany({ where: { ticket: { booking: { eventId: { in: eventIds } } } } });
        await prisma.issuedTicket.deleteMany({ where: { booking: { eventId: { in: eventIds } } } });
        await prisma.demoPayment.deleteMany({ where: { booking: { eventId: { in: eventIds } } } });
        await prisma.booking.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.ticketTier.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
      }
      if (userEmails.length) await prisma.user.deleteMany({ where: { email: { in: userEmails } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it("pays idempotently, issues unique tickets, checks in once, and refunds on one cancellation", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const email = `tickora-demo-${suffix}@example.test`;
    const adminEmail = `tickora-demo-admin-${suffix}@example.test`;
    userEmails.push(email, adminEmail);
    const password = `DemoTest-${suffix}-Password`;
    const passwordHash = await bcrypt.hash(password, 4);
    const user = await prisma.user.create({ data: { email, name: "Demo Buyer", passwordHash } });
    await prisma.user.create({ data: { email: adminEmail, name: "Demo Checker", passwordHash, role: "ADMIN" } });
    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const event = await prisma.event.create({ data: {
      code: `DTEST-${suffix}`,
      name: `DEMO Test Night ${suffix}`,
      description: "Synthetic test event.", category: "comedy", venueName: "Demo Test Hall", venueAddress: "Test District, Pune",
      city: "Pune", country: "India", timezone: "Asia/Kolkata", latitude: 18.52, longitude: 73.85,
      startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), ticketPrice: 500, totalSeats: 4, availableSeats: 4,
      isDemo: true, demoKey: `integration-${suffix}`,
    } });
    eventIds.push(event.id);
    const tier = await prisma.ticketTier.create({ data: { eventId: event.id, name: "Standard", price: 500, totalSeats: 4, availableSeats: 4 } });
    const buyer = request.agent(app);
    const checker = request.agent(app);
    expect((await buyer.post("/api/auth/login").send({ email, password })).status).toBe(200);
    expect((await checker.post("/api/auth/login").send({ email: adminEmail, password })).status).toBe(200);

    const order = { eventId: event.id, ticketTierId: tier.id, tickets: 2, method: "UPI", outcome: "SUCCESS", idempotencyKey: randomUUID() };
    const paid = await buyer.post("/api/bookings/demo-payments").send(order);
    expect(paid.status).toBe(201);
    expect(paid.body.data.paymentStatus).toBe("SUCCESS");
    expect(paid.body.data.tickets).toHaveLength(2);
    expect(new Set(paid.body.data.tickets.map((ticket: { token: string }) => ticket.token)).size).toBe(2);
    expect(paid.body.demoNotice).toContain("NO REAL MONEY");
    expect((await buyer.post("/api/bookings/demo-payments").send(order)).body.data.bookingId).toBe(paid.body.data.bookingId);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).availableSeats).toBe(2);
    expect((await prisma.ticketTier.findUniqueOrThrow({ where: { id: tier.id } })).availableSeats).toBe(2);

    const token = paid.body.data.tickets[0].token as string;
    expect((await buyer.post("/api/admin/verify-ticket").send({ token })).status).toBe(403);
    expect((await checker.post("/api/admin/verify-ticket").send({ token })).body.data.status).toBe("VALID");
    expect((await checker.post("/api/admin/verify-ticket").send({ token })).body.data.status).toBe("ALREADY_USED");

    const failed = await buyer.post("/api/bookings/demo-payments").send({ ...order, outcome: "FAILED", idempotencyKey: randomUUID() });
    expect(failed.body.data.bookingStatus).toBe("FAILED");
    expect(failed.body.data.tickets).toHaveLength(0);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).availableSeats).toBe(2);

    expect((await buyer.post(`/api/bookings/${paid.body.data.bookingId}/cancel`).send()).status).toBe(409);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).availableSeats).toBe(2);

    const cancelOrder = await buyer.post("/api/bookings/demo-payments").send({ ...order, tickets: 1, outcome: "SUCCESS", idempotencyKey: randomUUID() });
    const refundableBookingId = cancelOrder.body.data.bookingId as string;
    const refundableToken = cancelOrder.body.data.tickets[0].token as string;
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).availableSeats).toBe(1);
    expect((await buyer.post(`/api/bookings/${refundableBookingId}/cancel`).send()).status).toBe(200);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).availableSeats).toBe(2);
    expect((await prisma.ticketTier.findUniqueOrThrow({ where: { id: tier.id } })).availableSeats).toBe(2);
    expect((await prisma.demoPayment.findUniqueOrThrow({ where: { bookingId: refundableBookingId } })).status).toBe("REFUNDED");
    expect((await checker.post("/api/admin/verify-ticket").send({ token: refundableToken })).body.data.status).toBe("REFUNDED");
    expect((await buyer.post(`/api/bookings/${refundableBookingId}/cancel`).send()).status).toBe(409);
  });
});
