import type { Request, Response } from "express";
import { addSeatsSchema, createEventSchema, eventSearchSchema, updateEventSchema } from "../schemas/event-schemas.js";
import { eventService } from "../services/event-runtime.js";
import { asyncHandler } from "../shared/async-handler.js";
import { z } from "zod";

const idSchema = z.string().uuid();
const eventCodeSchema = z.string().min(1).max(40);

export const searchEvents = asyncHandler(async (request: Request, response: Response) => {
  const filters = eventSearchSchema.parse(request.query);
  const result = await eventService.search(filters);
  response.json({
    data: result.events,
    pagination: { page: filters.page, limit: filters.limit, total: result.total },
  });
});

export const searchAdminEvents = asyncHandler(async (request: Request, response: Response) => {
  const filters = eventSearchSchema.parse(request.query);
  const result = await eventService.searchAdmin(filters);
  response.json({
    data: result.events,
    pagination: { page: filters.page, limit: filters.limit, total: result.total },
  });
});

export const getEvent = asyncHandler(async (request: Request, response: Response) => {
  const event = await eventService.find(eventCodeSchema.parse(request.params.id));
  response.json({ data: event });
});

export const createEvent = asyncHandler(async (request: Request, response: Response) => {
  const input = createEventSchema.parse(request.body);
  const event = await eventService.create(input);
  response.status(201).json({ data: event });
});

export const updateEvent = asyncHandler(async (request: Request, response: Response) => {
  const input = updateEventSchema.parse(request.body);
  const event = await eventService.update(idSchema.parse(request.params.id), input);
  response.json({ data: event });
});

export const deleteEvent = asyncHandler(async (request: Request, response: Response) => {
  await eventService.remove(idSchema.parse(request.params.id));
  response.status(204).end();
});

export const addSeats = asyncHandler(async (request: Request, response: Response) => {
  const { seats } = addSeatsSchema.parse(request.body);
  const event = await eventService.addSeats(idSchema.parse(request.params.id), seats);
  response.json({ data: event });
});
