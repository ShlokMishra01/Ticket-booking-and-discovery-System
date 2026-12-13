import { describe, expect, it } from "vitest";
import { validateTicketRequest } from "./booking-rules.js";

describe("ticket request validation", () => {
  it("accepts a positive whole number of tickets", () => {
    expect(validateTicketRequest(2, 5)).toEqual({ ok: true, tickets: 2 });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid ticket count %s",
    (tickets) => {
      expect(validateTicketRequest(tickets, 5)).toEqual({
        ok: false,
        reason: "INVALID_TICKET_COUNT",
      });
    },
  );

  it("rejects a request larger than available inventory", () => {
    expect(validateTicketRequest(6, 5)).toEqual({
      ok: false,
      reason: "INSUFFICIENT_INVENTORY",
    });
  });
});
