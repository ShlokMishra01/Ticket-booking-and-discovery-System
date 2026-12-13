import type { Request, Response } from "express";
import { z } from "zod";
import { getWaitlistStatus, joinWaitlist, leaveWaitlist } from "../services/waitlist-service.js";
import { asyncHandler } from "../shared/async-handler.js";

const idSchema = z.string().uuid();
const joinSchema = z.object({
  requestedSeats: z.number().int().min(1).max(10).default(1),
}).strict();

export const joinEventWaitlist = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const { requestedSeats } = joinSchema.parse(request.body ?? {});
  const entry = await joinWaitlist({ eventId, userId: request.user!.id, requestedSeats });
  response.status(201).json({ data: entry });
});

export const getEventWaitlistStatus = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const data = await getWaitlistStatus({ eventId, userId: request.user!.id });
  response.json({ data });
});

export const leaveEventWaitlist = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const data = await leaveWaitlist({ eventId, userId: request.user!.id });
  response.json({ data });
});
