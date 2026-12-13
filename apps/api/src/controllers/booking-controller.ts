import { z } from "zod";
import type { Request, Response } from "express";
import { bookingHistoryService, bookingService, cancellationService } from "../services/booking-runtime.js";
import { asyncHandler } from "../shared/async-handler.js";
import { HttpError } from "../shared/http-error.js";

const idSchema = z.string().uuid();
const bookSchema = z.object({ tickets: z.number().int().min(1) }).strict();

export const bookTickets = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const { tickets } = bookSchema.parse(request.body);
  const result = await bookingService.book({
    eventId,
    userId: request.user!.id,
    tickets,
    now: new Date(),
  });
  if (!result.ok) throw bookingError(result.reason);
  response.status(201).json({ data: result.booking });
});

export const myBookings = asyncHandler(async (request: Request, response: Response) => {
  const data = await bookingHistoryService.listForUser(request.user!.id);
  response.json({ data });
});

export const cancelBooking = asyncHandler(async (request: Request, response: Response) => {
  const bookingId = idSchema.parse(request.params.id);
  const result = await cancellationService.cancel({
    bookingId,
    userId: request.user!.id,
    now: new Date(),
  });
  if (!result.ok) {
    const errors = {
      BOOKING_NOT_FOUND: new HttpError(404, "BOOKING_NOT_FOUND", "The booking could not be found."),
      NOT_CANCELLABLE: new HttpError(409, "BOOKING_NOT_CANCELLABLE", "Only confirmed bookings can be cancelled."),
      EVENT_STARTED: new HttpError(409, "EVENT_STARTED", "A booking cannot be cancelled after the event starts."),
      TICKET_ALREADY_CHECKED_IN: new HttpError(409, "TICKET_ALREADY_CHECKED_IN", "This booking cannot be cancelled after one of its tickets has been checked in."),
    } as const;
    throw errors[result.reason];
  }
  response.json({ data: { id: result.bookingId, status: "CANCELLED", ticketsRestored: result.ticketsRestored } });
});

function bookingError(reason: "INVALID_TICKET_COUNT" | "EVENT_NOT_FOUND" | "EVENT_STARTED" | "EVENT_UNAVAILABLE" | "INSUFFICIENT_INVENTORY") {
  const errors = {
    INVALID_TICKET_COUNT: new HttpError(400, "INVALID_TICKET_COUNT", "Ticket count must be a whole number of at least one."),
    EVENT_NOT_FOUND: new HttpError(404, "EVENT_NOT_FOUND", "The event could not be found."),
    EVENT_STARTED: new HttpError(409, "EVENT_STARTED", "This event has already started."),
    EVENT_UNAVAILABLE: new HttpError(409, "EVENT_UNAVAILABLE", "This event is not available for booking."),
    INSUFFICIENT_INVENTORY: new HttpError(409, "INSUFFICIENT_INVENTORY", "There are not enough seats available."),
  } as const;
  return errors[reason];
}
