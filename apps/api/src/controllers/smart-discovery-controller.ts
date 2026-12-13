import type { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { getRelatedEvents, runSmartDiscovery } from "../services/smart-discovery-service.js";
import { asyncHandler } from "../shared/async-handler.js";

const idSchema = z.string().uuid();

const discoverSchema = z.object({
  query: z.string().trim().max(300).default(""),
  previousContext: z
    .object({
      city: z.string().optional(),
      categories: z.array(z.string()).optional(),
      keywords: z.array(z.string()).optional(),
      minPrice: z.number().optional(),
      maxPrice: z.number().optional(),
      freeOnly: z.boolean().optional(),
      dateLabel: z.string().optional(),
      fromIso: z.string().optional(),
      toIso: z.string().optional(),
      groupSize: z.number().int().min(1).max(10).optional(),
      venuePreference: z.string().optional(),
      sourceType: z.enum(["EXTERNAL", "DEMO", "INTERNAL"]).optional(),
    })
    .optional(),
  limit: z.number().int().min(1).max(36).optional(),
});

export const smartDiscoverEvents = asyncHandler(async (request: Request, response: Response) => {
  const input = discoverSchema.parse(request.body ?? {});
  const data = await runSmartDiscovery(input);
  response.json({ data });
});

export const relatedEvents = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  const data = await getRelatedEvents(eventId);
  response.json({ data });
});

export const listSavedEvents = asyncHandler(async (request: Request, response: Response) => {
  const rows = await prisma.savedEvent.findMany({
    where: { userId: request.user!.id },
    orderBy: { createdAt: "desc" },
    include: {
      event: {
        include: { ticketTiers: { orderBy: { price: "asc" } } },
      },
    },
  });
  response.json({ data: rows.map((r) => r.event) });
});

export const saveEvent = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  await prisma.savedEvent.upsert({
    where: { userId_eventId: { userId: request.user!.id, eventId } },
    create: { userId: request.user!.id, eventId },
    update: {},
  });
  response.status(201).json({ data: { saved: true, eventId } });
});

export const unsaveEvent = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.id);
  await prisma.savedEvent.deleteMany({ where: { userId: request.user!.id, eventId } });
  response.json({ data: { saved: false, eventId } });
});
