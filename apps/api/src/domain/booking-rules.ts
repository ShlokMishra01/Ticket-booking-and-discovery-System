export type TicketRequestResult =
  | { ok: true; tickets: number }
  | {
      ok: false;
      reason: "INVALID_TICKET_COUNT" | "INSUFFICIENT_INVENTORY";
    };

export function validateTicketRequest(
  tickets: number,
  availableSeats: number,
): TicketRequestResult {
  if (!Number.isSafeInteger(tickets) || tickets < 1) {
    return { ok: false, reason: "INVALID_TICKET_COUNT" };
  }

  if (!Number.isSafeInteger(availableSeats) || availableSeats < tickets) {
    return { ok: false, reason: "INSUFFICIENT_INVENTORY" };
  }

  return { ok: true, tickets };
}
