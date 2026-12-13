import type { Request, Response } from "express";
import { z } from "zod";
import { getSeatMap, holdSeats, releaseUserHolds } from "../services/seat-service.js";
import { asyncHandler } from "../shared/async-handler.js";

const idSchema = z.string().uuid();
const holdSchema = z.object({
  seatIds: z.array(z.string().uuid()).min(1).max(10),
}).strict();

export const getEventSeatMap = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const data = await getSeatMap(eventId, request.user?.id);
  response.json({ data });
});

export const holdEventSeats = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const { seatIds } = holdSchema.parse(request.body);
  const data = await holdSeats({ eventId, userId: request.user!.id, seatIds });
  response.status(201).json({ data });
});

export const releaseEventHolds = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const data = await releaseUserHolds({ eventId, userId: request.user!.id });
  response.json({ data });
});
