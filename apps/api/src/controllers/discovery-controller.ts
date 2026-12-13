import { EventSourceKind } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { assertSafeSourceUrl, syncAllEnabledSources, syncEventSourceWithRetry } from "../services/event-ingestion-service.js";
import { asyncHandler } from "../shared/async-handler.js";
import { HttpError } from "../shared/http-error.js";

const idSchema = z.string().uuid();

const createSourceSchema = z.object({
  name: z.string().trim().min(2).max(140),
  slug: z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/),
  kind: z.nativeEnum(EventSourceKind),
  url: z.string().url().max(800),
  defaultCity: z.string().trim().max(100).optional(),
  defaultCountry: z.string().trim().max(100).optional(),
  defaultTimezone: z.string().trim().max(80).optional(),
  defaultLatitude: z.number().finite().min(-90).max(90).optional(),
  defaultLongitude: z.number().finite().min(-180).max(180).optional(),
}).strict();

const updateSourceSchema = z.object({
  enabled: z.boolean().optional(),
  name: z.string().trim().min(2).max(140).optional(),
  url: z.string().url().max(800).optional(),
}).strict();

export const listEventSources = asyncHandler(async (_request: Request, response: Response) => {
  const sources = await prisma.eventSource.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { events: true } } },
  });
  response.json({ data: sources });
});

export const createEventSource = asyncHandler(async (request: Request, response: Response) => {
  const input = createSourceSchema.parse(request.body);
  assertSafeSourceUrl(input.url);
  const existing = await prisma.eventSource.findUnique({ where: { slug: input.slug } });
  if (existing) throw new HttpError(409, "SOURCE_SLUG_CONFLICT", "An event source with this slug already exists.");
  const source = await prisma.eventSource.create({ data: input });
  response.status(201).json({ data: source });
});

export const updateEventSource = asyncHandler(async (request: Request, response: Response) => {
  const id = idSchema.parse(request.params.id);
  const input = updateSourceSchema.parse(request.body);
  if (input.url) assertSafeSourceUrl(input.url);
  const source = await prisma.eventSource.update({ where: { id }, data: input });
  response.json({ data: source });
});

export const deleteEventSource = asyncHandler(async (request: Request, response: Response) => {
  const id = idSchema.parse(request.params.id);
  await prisma.eventSource.delete({ where: { id } });
  response.status(204).end();
});

export const syncEventSourceNow = asyncHandler(async (request: Request, response: Response) => {
  const id = idSchema.parse(request.params.id);
  const result = await syncEventSourceWithRetry(id, 1);
  response.json({ data: result });
});

export const syncAllEventSourcesNow = asyncHandler(async (_request: Request, response: Response) => {
  const summary = await syncAllEnabledSources();
  response.json({ data: summary });
});

export const getAdminAnalytics = asyncHandler(async (_request: Request, response: Response) => {
  const now = new Date();
  const [
    totalEvents,
    demoEvents,
    externalEvents,
    confirmedBookings,
    revenueAgg,
    activeTickets,
    checkedInTickets,
    activeHolds,
    waitingWaitlist,
    sourcesCount,
  ] = await Promise.all([
    prisma.event.count(),
    prisma.event.count({ where: { isDemo: true } }),
    prisma.event.count({ where: { sourceType: "EXTERNAL" } }),
    prisma.booking.count({ where: { status: "CONFIRMED" } }),
    prisma.booking.aggregate({ where: { status: "CONFIRMED" }, _sum: { totalPrice: true } }),
    prisma.issuedTicket.count({ where: { status: "ACTIVE" } }),
    prisma.issuedTicket.count({ where: { status: "CHECKED_IN" } }),
    prisma.seatHold.count({ where: { status: "ACTIVE", expiresAt: { gt: now } } }),
    prisma.waitlistEntry.count({ where: { status: { in: ["WAITING", "OFFERED"] } } }),
    prisma.eventSource.count({ where: { enabled: true } }),
  ]);

  response.json({
    data: {
      events: { total: totalEvents, demo: demoEvents, external: externalEvents },
      bookings: { confirmed: confirmedBookings, revenue: (revenueAgg._sum.totalPrice ?? 0).toString() },
      tickets: { active: activeTickets, checkedIn: checkedInTickets },
      inventory: { activeHolds, waitlistCount: waitingWaitlist },
      sources: { enabled: sourcesCount },
    },
  });
});
