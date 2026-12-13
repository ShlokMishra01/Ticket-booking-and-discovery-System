import type { Event } from "@prisma/client";
import type { CreateEventInput, EventSearchFilters, UpdateEventInput } from "../schemas/event-schemas.js";
import { HttpError } from "../shared/http-error.js";

export type EventSearchResult = { events: Event[]; total: number };
export type RemoveEventResult = "deleted" | "not-found" | "has-bookings";

export interface EventRepository {
  create(input: CreateEventInput): Promise<Event>;
  search(filters: EventSearchFilters, now: Date, includeInactive?: boolean): Promise<EventSearchResult>;
  find(idOrCode: string): Promise<Event | null>;
  update(id: string, input: UpdateEventInput): Promise<Event | null>;
  remove(id: string): Promise<RemoveEventResult>;
  addSeats(id: string, seats: number): Promise<Event | null>;
}

export class EventCodeConflictError extends Error {}

export class EventService {
  constructor(private readonly events: EventRepository) {}

  async create(input: CreateEventInput): Promise<Event> {
    try {
      return await this.events.create(input);
    } catch (error) {
      if (error instanceof EventCodeConflictError) {
        throw new HttpError(409, "EVENT_CODE_ALREADY_EXISTS", "An event with this code already exists.");
      }
      throw error;
    }
  }

  search(filters: EventSearchFilters, now = new Date()): Promise<EventSearchResult> {
    return this.events.search(filters, now);
  }

  searchAdmin(filters: EventSearchFilters): Promise<EventSearchResult> {
    return this.events.search(filters, new Date(0), true);
  }

  async find(idOrCode: string): Promise<Event> {
    const event = await this.events.find(idOrCode);
    if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "The event could not be found.");
    return event;
  }

  async update(id: string, input: UpdateEventInput): Promise<Event> {
    const current = await this.events.find(id);
    if (!current) throw new HttpError(404, "EVENT_NOT_FOUND", "The event could not be found.");
    const startsAt = input.startsAt ?? current.startsAt;
    const endsAt = input.endsAt ?? current.endsAt;
    if (endsAt <= startsAt) throw new HttpError(400, "INVALID_EVENT_DATES", "End time must be after start time.");
    try {
      const event = await this.events.update(id, input);
      if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "The event could not be found.");
      return event;
    } catch (error) {
      if (error instanceof EventCodeConflictError) {
        throw new HttpError(409, "EVENT_CODE_ALREADY_EXISTS", "An event with this code already exists.");
      }
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    const result = await this.events.remove(id);
    if (result === "not-found") throw new HttpError(404, "EVENT_NOT_FOUND", "The event could not be found.");
    if (result === "has-bookings") {
      throw new HttpError(409, "EVENT_HAS_BOOKINGS", "Events with bookings cannot be deleted.");
    }
  }

  async addSeats(id: string, seats: number): Promise<Event> {
    const event = await this.events.addSeats(id, seats);
    if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "The event could not be found.");
    return event;
  }
}
