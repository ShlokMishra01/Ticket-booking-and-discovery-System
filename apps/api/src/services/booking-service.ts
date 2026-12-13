import { validateTicketRequest } from "../domain/booking-rules.js";

export type ReservationCommand = {
  eventId: string;
  userId: string;
  tickets: number;
  now: Date;
};

export type ReservationResult =
  | { ok: true; booking: { id: string; tickets: number; totalPrice: string } }
  | {
      ok: false;
      reason:
        | "INVALID_TICKET_COUNT"
        | "EVENT_NOT_FOUND"
        | "EVENT_STARTED"
        | "EVENT_UNAVAILABLE"
        | "INSUFFICIENT_INVENTORY";
    };

export interface ReservationGateway {
  reserve(command: ReservationCommand): Promise<ReservationResult>;
}

export class BookingService {
  constructor(private readonly reservations: ReservationGateway) {}

  book(command: ReservationCommand): Promise<ReservationResult> {
    const validation = validateTicketRequest(command.tickets, Number.MAX_SAFE_INTEGER);
    if (!validation.ok) {
      return Promise.resolve(validation);
    }

    return this.reservations.reserve(command);
  }
}
