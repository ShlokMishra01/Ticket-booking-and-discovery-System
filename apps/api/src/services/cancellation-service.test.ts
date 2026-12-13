import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CancellationService,
  type CancellationGateway,
} from "./cancellation-service.js";

describe("CancellationService", () => {
  const cancelAtomically = vi.fn<CancellationGateway["cancel"]>();
  const service = new CancellationService({ cancel: cancelAtomically });
  const command = {
    bookingId: "booking-1",
    userId: "user-1",
    now: new Date("2026-01-01T00:00:00Z"),
  };

  beforeEach(() => cancelAtomically.mockReset());

  it("delegates ownership, state transition, and inventory restoration to one atomic operation", async () => {
    const result = { ok: true as const, bookingId: "booking-1", ticketsRestored: 2 };
    cancelAtomically.mockResolvedValue(result);

    await expect(service.cancel(command)).resolves.toEqual(result);
    expect(cancelAtomically).toHaveBeenCalledTimes(1);
    expect(cancelAtomically).toHaveBeenCalledWith(command);
  });

  it("preserves an atomic cancellation conflict", async () => {
    const result = { ok: false as const, reason: "EVENT_STARTED" as const };
    cancelAtomically.mockResolvedValue(result);
    await expect(service.cancel(command)).resolves.toEqual(result);
  });
});
