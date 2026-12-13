export interface BookingHistoryRepository {
  listForUser(userId: string): Promise<unknown[]>;
}

export class BookingHistoryService {
  constructor(private readonly bookings: BookingHistoryRepository) {}

  listForUser(userId: string): Promise<unknown[]> {
    return this.bookings.listForUser(userId);
  }
}
