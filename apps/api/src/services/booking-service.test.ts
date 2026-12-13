import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BookingService,
  type ReservationGateway,
} from "./booking-service.js";

describe("BookingService", () => {
  const reserve = vi.fn<ReservationGateway["reserve"]>();
  const service = new BookingService({ reserve });

  beforeEach(() => reserve.mockReset());

  it("rejects invalid ticket counts without touching inventory", async () => {
    const result = await service.book({
      eventId: "event-1",
      userId: "user-1",
      tickets: 1.5,
      now: new Date("2026-01-01T00:00:00Z"),
    });

    expect(result).toEqual({ ok: false, reason: "INVALID_TICKET_COUNT" });
    expect(reserve).not.toHaveBeenCalled();
  });

  it("delegates valid requests to the atomic reservation gateway", async () => {
    const command = {
      eventId: "event-1",
      userId: "user-1",
      tickets: 2,
      now: new Date("2026-01-01T00:00:00Z"),
    };
    const booking = { id: "booking-1", tickets: 2, totalPrice: "40.00" };
    reserve.mockResolvedValue({ ok: true, booking });

    await expect(service.book(command)).resolves.toEqual({ ok: true, booking });
    expect(reserve).toHaveBeenCalledWith(command);
  });

  it("passes repository conflicts through without retrying", async () => {
    const conflict = { ok: false as const, reason: "INSUFFICIENT_INVENTORY" as const };
    reserve.mockResolvedValue(conflict);

    await expect(
      service.book({
        eventId: "event-1",
        userId: "user-1",
        tickets: 1,
        now: new Date("2026-01-01T00:00:00Z"),
      }),
    ).resolves.toEqual(conflict);
    expect(reserve).toHaveBeenCalledTimes(1);
  });
});
