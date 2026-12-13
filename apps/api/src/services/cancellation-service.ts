export type CancellationCommand = { bookingId: string; userId: string; now: Date };
export type CancellationResult =
  | { ok: true; bookingId: string; ticketsRestored: number }
  | { ok: false; reason: "BOOKING_NOT_FOUND" | "NOT_CANCELLABLE" | "EVENT_STARTED" | "TICKET_ALREADY_CHECKED_IN" };

export interface CancellationGateway {
  cancel(command: CancellationCommand): Promise<CancellationResult>;
}

export class CancellationService {
  constructor(private readonly cancellations: CancellationGateway) {}

  cancel(command: CancellationCommand): Promise<CancellationResult> {
    return this.cancellations.cancel(command);
  }
}
