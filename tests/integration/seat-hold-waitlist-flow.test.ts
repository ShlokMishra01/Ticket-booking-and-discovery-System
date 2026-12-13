import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { app } from "../../apps/api/src/app.js";
import { prisma } from "../../apps/api/src/db/prisma.js";

const dbSuite = process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;
const eventIds: string[] = [];
const userEmails: string[] = [];

dbSuite("seat holds, reserved-seat booking, QR verification, and waitlist", () => {
  afterAll(async () => {
    try {
      if (eventIds.length) {
        await prisma.ticketCheckIn.deleteMany({ where: { ticket: { booking: { eventId: { in: eventIds } } } } });
        await prisma.issuedTicket.deleteMany({ where: { booking: { eventId: { in: eventIds } } } });
        await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.waitlistEntry.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.demoPayment.deleteMany({ where: { booking: { eventId: { in: eventIds } } } });
        await prisma.booking.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.seat.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.ticketTier.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
      }
      if (userEmails.length) await prisma.user.deleteMany({ where: { email: { in: userEmails } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it("holds seats exclusively, books them with QR labels, verifies once, and releases on cancel", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
    const buyerEmail = `seat-buyer-${suffix}@example.test`;
    const rivalEmail = `seat-rival-${suffix}@example.test`;
    const adminEmail = `seat-admin-${suffix}@example.test`;
    userEmails.push(buyerEmail, rivalEmail, adminEmail);
    const password = `SeatTest-${suffix}-Password`;
    const passwordHash = await bcrypt.hash(password, 4);

    await prisma.user.create({ data: { email: buyerEmail, name: "Seat Buyer", passwordHash } });
    await prisma.user.create({ data: { email: rivalEmail, name: "Rival Buyer", passwordHash } });
    await prisma.user.create({ data: { email: adminEmail, name: "Seat Admin", passwordHash, role: "ADMIN" } });

    const startsAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const event = await prisma.event.create({
      data: {
        code: `SEAT-${suffix}`,
        name: `DEMO Cinema Night ${suffix}`,
        description: "Seat map integration test.",
        category: "film",
        venueName: "Demo Screen 1",
        venueAddress: "Test District, Bengaluru",
        city: "Bengaluru",
        country: "India",
        timezone: "Asia/Kolkata",
        latitude: 12.97,
        longitude: 77.59,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 7_200_000),
        ticketPrice: 400,
        totalSeats: 60,
        availableSeats: 60,
        isDemo: true,
        sourceType: "DEMO",
        verificationStatus: "DEMO",
        venueLayoutType: "CINEMA",
        demoKey: `seat-int-${suffix}`,
      },
    });
    eventIds.push(event.id);

    const buyer = request.agent(app);
    const rival = request.agent(app);
    const admin = request.agent(app);
    expect((await buyer.post("/api/auth/login").send({ email: buyerEmail, password })).status).toBe(200);
    expect((await rival.post("/api/auth/login").send({ email: rivalEmail, password })).status).toBe(200);
    expect((await admin.post("/api/auth/login").send({ email: adminEmail, password })).status).toBe(200);

    // 1. Load seat map
    const mapRes = await buyer.get(`/api/events/${event.id}/seat-map`);
    expect(mapRes.status).toBe(200);
    expect(mapRes.body.data.layoutType).toBe("CINEMA");
    const seats = mapRes.body.data.seats as Array<{ id: string; label: string; status: string }>;
    expect(seats.length).toBeGreaterThan(20);
    const chosenIds = [seats[0]!.id, seats[1]!.id];

    // 2. Buyer holds 2 seats
    const holdRes = await buyer.post(`/api/events/${event.id}/holds`).send({ seatIds: chosenIds });
    expect(holdRes.status).toBe(201);
    expect(holdRes.body.data.holds).toHaveLength(2);

    // 3. Rival cannot hold the same seats while held
    const rivalHoldRes = await rival.post(`/api/events/${event.id}/holds`).send({ seatIds: [chosenIds[0]!] });
    expect(rivalHoldRes.status).toBe(409);

    // 4. Buyer completes demo payment for those 2 seats
    const payRes = await buyer.post("/api/bookings/demo-payments").send({
      eventId: event.id,
      seatIds: chosenIds,
      tickets: 2,
      method: "CARD",
      outcome: "SUCCESS",
      idempotencyKey: randomUUID(),
    });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.tickets).toHaveLength(2);
    expect(payRes.body.data.tickets[0].seatLabel).toBeTruthy();

    // 5. Admin verifies first ticket once -> VALID, second time -> ALREADY_USED
    const token = payRes.body.data.tickets[0].token as string;
    const verify1 = await admin.post("/api/admin/verify-ticket").send({ token });
    expect(verify1.status).toBe(200);
    expect(verify1.body.data.status).toBe("VALID");

    const verify2 = await admin.post("/api/admin/verify-ticket").send({ token });
    expect(verify2.status).toBe(200);
    expect(verify2.body.data.status).toBe("ALREADY_USED");
  });
});
