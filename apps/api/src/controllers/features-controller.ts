import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { EventSourceType, EventStatus, EventVerificationStatus, Prisma, VenueLayoutType } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { apiCache } from "../lib/cache.js";
import { llmRouter } from "../services/llm-router.js";
import { getWeatherForEvent } from "../services/weather-service.js";
import { asyncHandler } from "../shared/async-handler.js";
import { HttpError } from "../shared/http-error.js";

export const eventStreamEmitter = new EventEmitter();

const idSchema = z.string().uuid();

const submitEventSchema = z.object({
  name: z.string().trim().min(3).max(180),
  description: z.string().trim().min(10).max(5000),
  category: z.string().trim().min(2).max(60),
  venueName: z.string().trim().min(2).max(180),
  city: z.string().trim().min(2).max(100),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  ticketPrice: z.coerce.number().min(0).max(500000).default(0),
  externalUrl: z.string().url().max(800).optional().or(z.literal("")),
  organizerName: z.string().trim().min(2).max(160),
  submitterEmail: z.string().email().max(320),
}).strict().refine((v) => v.endsAt > v.startsAt, { message: "End time must be after start time." });

export const getEventStats = asyncHandler(async (_request: Request, response: Response) => {
  const cached = apiCache.get("event-stats");
  if (cached) {
    response.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
    response.json({ data: cached });
    return;
  }

  const now = new Date();
  const [totalUpcoming, externalUpcoming, demoUpcoming, byCity] = await Promise.all([
    prisma.event.count({ where: { status: EventStatus.PUBLISHED, startsAt: { gt: now } } }),
    prisma.event.count({ where: { status: EventStatus.PUBLISHED, startsAt: { gt: now }, sourceType: EventSourceType.EXTERNAL } }),
    prisma.event.count({ where: { status: EventStatus.PUBLISHED, startsAt: { gt: now }, isDemo: true } }),
    prisma.event.groupBy({
      by: ["city"],
      _count: { id: true },
      where: { status: EventStatus.PUBLISHED, startsAt: { gt: now } },
      orderBy: { _count: { id: "desc" } },
      take: 16,
    }),
  ]);

  const data = {
    totalUpcoming,
    externalUpcoming,
    demoUpcoming,
    cities: byCity.map((c) => ({ city: c.city, count: c._count.id })),
  };
  apiCache.set("event-stats", data);
  response.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
  response.json({ data });
});

export const streamEvents = (request: Request, response: Response) => {
  response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  response.setHeader("Cache-Control", "no-cache, no-transform");
  response.setHeader("Connection", "keep-alive");
  response.flushHeaders?.();

  const onIngested = (payload: { count: number; sourceName: string }) => {
    response.write(`event: new_events\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  eventStreamEmitter.on("ingested", onIngested);
  const keepAlive = setInterval(() => response.write(": ping\n\n"), 25_000);

  request.on("close", () => {
    clearInterval(keepAlive);
    eventStreamEmitter.off("ingested", onIngested);
  });
};

export const getEventWeather = asyncHandler(async (request: Request, response: Response) => {
  const id = idSchema.parse(request.params.id);
  const event = await prisma.event.findUnique({
    where: { id },
    select: { latitude: true, longitude: true, startsAt: true, hasVerifiedCoordinates: true },
  });
  if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "Event not found.");
  const weather = await getWeatherForEvent(event.latitude, event.longitude, event.startsAt);
  response.setHeader("Cache-Control", "public, max-age=900");
  response.json({ data: weather });
});

export const downloadEventIcs = asyncHandler(async (request: Request, response: Response) => {
  const id = idSchema.parse(request.params.id);
  const event = await prisma.event.findUnique({ where: { id } });
  if (!event) throw new HttpError(404, "EVENT_NOT_FOUND", "Event not found.");

  const ics = buildIcsDocument([event], `TICKORA · ${event.name}`);
  response.setHeader("Content-Type", "text/calendar; charset=utf-8");
  response.setHeader("Content-Disposition", `attachment; filename="${event.code}.ics"`);
  response.send(ics);
});

export const getCityFeedIcs = asyncHandler(async (request: Request, response: Response) => {
  const city = String(request.params.city ?? "").replace(/\.ics$/i, "").trim();
  const events = await prisma.event.findMany({
    where: { status: EventStatus.PUBLISHED, startsAt: { gt: new Date() }, city: { contains: city, mode: "insensitive" } },
    orderBy: { startsAt: "asc" },
    take: 50,
  });
  response.setHeader("Content-Type", "text/calendar; charset=utf-8");
  response.send(buildIcsDocument(events, `TICKORA · ${city}`));
});

export const getCityFeedRss = asyncHandler(async (request: Request, response: Response) => {
  const city = String(request.params.city ?? "").replace(/\.xml$/i, "").trim();
  const events = await prisma.event.findMany({
    where: { status: EventStatus.PUBLISHED, startsAt: { gt: new Date() }, city: { contains: city, mode: "insensitive" } },
    orderBy: { startsAt: "asc" },
    take: 50,
  });
  const items = events
    .map(
      (e) => `<item>
      <guid>${e.id}</guid>
      <title>${escapeXml(e.name)}</title>
      <link>${escapeXml(e.externalUrl ?? `http://localhost:5180/events/${e.code}`)}</link>
      <pubDate>${e.startsAt.toUTCString()}</pubDate>
      <description>${escapeXml(`${e.venueName}, ${e.city} — ${e.description.slice(0, 240)}`)}</description>
    </item>`,
    )
    .join("\n");
  response.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
  response.send(`<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>TICKORA Events · ${escapeXml(city)}</title><link>http://localhost:5180</link><description>Upcoming events in ${escapeXml(city)}</description>${items}</channel></rss>`);
});

export const submitCommunityEvent = asyncHandler(async (request: Request, response: Response) => {
  const input = submitEventSchema.parse(request.body);
  const created = await prisma.submittedEvent.create({
    data: {
      ...input,
      externalUrl: input.externalUrl || null,
      ticketPrice: new Prisma.Decimal(input.ticketPrice.toFixed(2)),
    },
  });
  response.status(201).json({ data: created });
});

export const listSubmissions = asyncHandler(async (_request: Request, response: Response) => {
  const rows = await prisma.submittedEvent.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  response.json({ data: rows });
});

export const moderateSubmission = asyncHandler(async (request: Request, response: Response) => {
  const id = idSchema.parse(request.params.id);
  const { action } = z.object({ action: z.enum(["APPROVE", "REJECT"]) }).parse(request.body);
  const sub = await prisma.submittedEvent.findUnique({ where: { id } });
  if (!sub) throw new HttpError(404, "SUBMISSION_NOT_FOUND", "Submission not found.");

  if (action === "REJECT") {
    const updated = await prisma.submittedEvent.update({ where: { id }, data: { status: "REJECTED" } });
    response.json({ data: updated });
    return;
  }

  const code = `SUB-${randomUUID().slice(0, 8).toUpperCase()}`;
  await prisma.$transaction([
    prisma.submittedEvent.update({ where: { id }, data: { status: "APPROVED" } }),
    prisma.event.create({
      data: {
        code,
        name: sub.name,
        description: sub.description,
        category: sub.category.toLowerCase(),
        venueName: sub.venueName,
        venueAddress: sub.city,
        city: sub.city,
        country: "India",
        timezone: "Asia/Kolkata",
        latitude: 20.5937,
        longitude: 78.9629,
        hasVerifiedCoordinates: false,
        startsAt: sub.startsAt,
        endsAt: sub.endsAt,
        ticketPrice: sub.ticketPrice,
        priceKnown: true,
        totalSeats: 0,
        availableSeats: 0,
        status: EventStatus.PUBLISHED,
        organizerName: sub.organizerName,
        externalUrl: sub.externalUrl,
        ticketUrl: sub.externalUrl,
        sourceType: EventSourceType.INTERNAL,
        verificationStatus: EventVerificationStatus.VERIFIED,
        venueLayoutType: VenueLayoutType.GENERAL_ADMISSION,
      },
    }),
  ]);
  apiCache.delete("event-stats");
  response.json({ data: { id, status: "APPROVED", code } });
});

export const getLlmStatus = asyncHandler(async (_request: Request, response: Response) => {
  response.json({ data: llmRouter.getStatus() });
});

function buildIcsDocument(
  events: Array<{ id: string; code: string; name: string; description: string; venueName: string; city: string; startsAt: Date; endsAt: Date; externalUrl: string | null }>,
  calName: string,
) {
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const vevents = events
    .map(
      (e) => [
        "BEGIN:VEVENT",
        `UID:${e.id}@tickora.local`,
        `DTSTAMP:${fmt(new Date())}`,
        `DTSTART:${fmt(e.startsAt)}`,
        `DTEND:${fmt(e.endsAt)}`,
        `SUMMARY:${e.name.replace(/\r?\n/g, " ")}`,
        `LOCATION:${`${e.venueName}, ${e.city}`.replace(/\r?\n/g, " ")}`,
        `DESCRIPTION:${e.description.slice(0, 300).replace(/\r?\n/g, " ")}`,
        ...(e.externalUrl ? [`URL:${e.externalUrl}`] : []),
        "END:VEVENT",
      ].join("\r\n"),
    )
    .join("\r\n");

  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//TICKORA//India Events//EN\r\nX-WR-CALNAME:${calName}\r\n${vevents}\r\nEND:VCALENDAR`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
