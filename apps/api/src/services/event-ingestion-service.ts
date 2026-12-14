import { createHash } from "node:crypto";
import { EventSourceKind, EventSourceType, EventStatus, EventVerificationStatus, Prisma, VenueLayoutType } from "@prisma/client";
import * as cheerio from "cheerio";
import { prisma } from "../db/prisma.js";
import { apiCache } from "../lib/cache.js";
import { eventStreamEmitter } from "../controllers/features-controller.js";
import { computeEventFingerprint, fetchTicketmasterIndiaEvents, fetchWikidataIndianFestivals } from "./event-adapters.js";
import { syncEventEmbeddings } from "./embedding-service.js";
import { HttpError } from "../shared/http-error.js";

export type NormalizedExternalEvent = {
  externalId: string;
  externalUrl: string;
  ticketUrl: string | null;
  locality: string | null;
  externalPriceMax: number | null;
  ticketOptions: Array<{ name: string; price: number | null; currency: string }> | null;
  seatingPreviewLayout: VenueLayoutType;
  name: string;
  description: string;
  category: string;
  venueName: string;
  venueAddress: string;
  city: string;
  country: string;
  timezone: string;
  latitude: number;
  longitude: number;
  hasVerifiedCoordinates: boolean;
  startsAt: Date;
  endsAt: Date;
  ticketPrice: number;
  priceKnown: boolean;
  isCancelled?: boolean;
  imageUrl?: string | null;
  organizerName: string;
};

type SourceDefaults = {
  id: string;
  name: string;
  slug: string;
  kind: EventSourceKind;
  url: string;
  defaultCity: string | null;
  defaultCountry: string | null;
  defaultTimezone: string | null;
  defaultLatitude: number | null;
  defaultLongitude: number | null;
};

export function assertSafeSourceUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError(400, "INVALID_SOURCE_URL", "Source URL must be a valid http or https URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new HttpError(400, "INVALID_SOURCE_URL", "Only http and https source URLs are supported.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.endsWith(".local")
  ) {
    throw new HttpError(400, "UNSAFE_SOURCE_URL", "Private or loopback network URLs are not permitted.");
  }
  return parsed;
}

export function parseJsonLdEvents(html: string, source: SourceDefaults): NormalizedExternalEvent[] {
  const $ = cheerio.load(html);
  const results: NormalizedExternalEvent[] = [];

  $("script[type='application/ld+json']").each((_idx, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const candidates = flattenJsonLd(parsed);
      for (const item of candidates) {
        const type = String(item["@type"] ?? "");
        if (!type.toLowerCase().includes("event")) continue;
        const normalized = normalizeJsonLdObject(item, source);
        if (normalized) results.push(normalized);
      }
    } catch {
      // Ignore malformed JSON-LD blocks on public pages
    }
  });

  return results;
}

function flattenJsonLd(input: unknown): Array<Record<string, unknown>> {
  if (!input || typeof input !== "object") return [];
  if (Array.isArray(input)) return input.flatMap(flattenJsonLd);
  const obj = input as Record<string, unknown>;
  if (Array.isArray(obj["@graph"])) return flattenJsonLd(obj["@graph"]);
  return [obj];
}

function normalizeJsonLdObject(item: Record<string, unknown>, source: SourceDefaults): NormalizedExternalEvent | null {
  const name = typeof item.name === "string" ? decodeHtmlEntities(item.name.trim()) : "";
  const startRaw = typeof item.startDate === "string" ? item.startDate : "";
  if (!name || !startRaw) return null;

  const startsAt = new Date(startRaw);
  if (Number.isNaN(startsAt.getTime())) return null;
  const endRaw = typeof item.endDate === "string" ? item.endDate : "";
  const parsedEnd = endRaw ? new Date(endRaw) : null;
  const endsAt = parsedEnd && !Number.isNaN(parsedEnd.getTime()) && parsedEnd > startsAt
    ? parsedEnd
    : new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);

  const location = (item.location && typeof item.location === "object" ? item.location : {}) as Record<string, unknown>;
  const address = (location.address && typeof location.address === "object" ? location.address : {}) as Record<string, unknown>;
  const geo = (location.geo && typeof location.geo === "object" ? location.geo : {}) as Record<string, unknown>;
  const offersList = Array.isArray(item.offers) ? item.offers : item.offers ? [item.offers] : [];
  const offerObj = (offersList[0] && typeof offersList[0] === "object" ? offersList[0] : {}) as Record<string, unknown>;
  const organizerObj = (item.organizer && typeof item.organizer === "object" ? item.organizer : {}) as Record<string, unknown>;

  const externalUrl = typeof item.url === "string" && item.url.startsWith("http")
    ? item.url
    : typeof offerObj.url === "string" && offerObj.url.startsWith("http")
      ? offerObj.url
      : source.url;

  const ticketUrl = typeof offerObj.url === "string" && offerObj.url.startsWith("http")
    ? offerObj.url
    : externalUrl;

  const externalId = typeof item["@id"] === "string"
    ? item["@id"]
    : typeof item.url === "string" && item.url.startsWith("http")
      ? item.url
      : stableId(`${source.slug}:${name}:${startsAt.toISOString()}`);

  const hasExplicitPrice = offerObj.price !== undefined && offerObj.price !== null && String(offerObj.price).trim() !== "";
  const rawPrice = hasExplicitPrice ? Number(offerObj.price) : 0;
  const rawHighPrice = offerObj.highPrice !== undefined ? Number(offerObj.highPrice) : NaN;
  const priceKnown = hasExplicitPrice && Number.isFinite(rawPrice) && rawPrice >= 0;
  const ticketPrice = priceKnown ? rawPrice : 0;
  const externalPriceMax = Number.isFinite(rawHighPrice) && rawHighPrice >= ticketPrice ? rawHighPrice : null;
  const ticketOptions = offersList
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === "object"))
    .map((o) => {
      const p = o.price !== undefined && o.price !== null && String(o.price).trim() !== "" ? Number(o.price) : NaN;
      return {
        name: typeof o.name === "string" && o.name.trim() ? o.name.trim() : "General Admission",
        price: Number.isFinite(p) && p >= 0 ? p : null,
        currency: typeof o.priceCurrency === "string" ? o.priceCurrency : "INR",
      };
    });

  const imageUrl = typeof item.image === "string"
    ? item.image
    : Array.isArray(item.image) && typeof item.image[0] === "string"
      ? item.image[0]
      : null;

  const parsedLat = Number(geo.latitude);
  const parsedLon = Number(geo.longitude);
  const hasVerifiedCoordinates = (geo.latitude !== undefined && geo.longitude !== undefined
    && Number.isFinite(parsedLat) && Number.isFinite(parsedLon) && (parsedLat !== 0 || parsedLon !== 0))
    || (source.defaultLatitude !== null && source.defaultLongitude !== null);

  const latitude = (geo.latitude !== undefined && geo.longitude !== undefined && Number.isFinite(parsedLat) && Number.isFinite(parsedLon) && (parsedLat !== 0 || parsedLon !== 0))
    ? parsedLat
    : (source.defaultLatitude ?? 20.5937);
  const longitude = (geo.latitude !== undefined && geo.longitude !== undefined && Number.isFinite(parsedLat) && Number.isFinite(parsedLon) && (parsedLat !== 0 || parsedLon !== 0))
    ? parsedLon
    : (source.defaultLongitude ?? 78.9629);
  const isCancelled = String(item.eventStatus ?? "").toLowerCase().includes("eventcancelled");
  const attendanceMode = String(item.eventAttendanceMode ?? "").toLowerCase();
  if (attendanceMode.includes("onlineeventattendancemode") || !location.name) {
    return null;
  }

  const rawCity = (typeof address.addressLocality === "string" && address.addressLocality.trim()) || source.defaultCity || "India";
  const city = normalizeCityName(rawCity);

  const category = inferCategory(name, String(item["@type"] ?? ""));
  const venueName = (typeof location.name === "string" && decodeHtmlEntities(location.name.trim())) || `${city} Venue`;
  const locality = (typeof address.addressLocality === "string" && address.addressLocality.trim()) || city;

  return {
    externalId: externalId.slice(0, 250),
    externalUrl: externalUrl.slice(0, 790),
    ticketUrl: ticketUrl.slice(0, 790),
    locality: locality.slice(0, 120),
    externalPriceMax,
    ticketOptions: ticketOptions.length > 0 ? ticketOptions : null,
    seatingPreviewLayout: inferPreviewLayout(venueName, category),
    name: name.slice(0, 180),
    description: (typeof item.description === "string" && decodeHtmlEntities(item.description.trim()))
      || `Public event listed via ${source.name}.`,
    category,
    venueName,
    venueAddress: (typeof address.streetAddress === "string" && decodeHtmlEntities(address.streetAddress.trim()))
      || (typeof location.address === "string" ? decodeHtmlEntities(location.address) : "")
      || city,
    city: city.slice(0, 100),
    country: (typeof address.addressCountry === "string" && address.addressCountry.trim()) || source.defaultCountry || "India",
    timezone: source.defaultTimezone || "Asia/Kolkata",
    latitude,
    longitude,
    hasVerifiedCoordinates,
    startsAt,
    endsAt,
    ticketPrice,
    priceKnown,
    isCancelled,
    imageUrl,
    organizerName: (typeof organizerObj.name === "string" && decodeHtmlEntities(organizerObj.name.trim())) || source.name,
  };
}

export function parseIcsEvents(icsText: string, source: SourceDefaults): NormalizedExternalEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);
  const events: NormalizedExternalEvent[] = [];
  let current: Array<{ key: string; params: string; value: string }> | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = [];
      continue;
    }
    if (line === "END:VEVENT" && current) {
      const normalized = normalizeIcsObject(current, source);
      if (normalized) events.push(normalized);
      current = null;
      continue;
    }
    if (!current) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const left = line.slice(0, colonIdx);
    const semiIdx = left.indexOf(";");
    const key = (semiIdx === -1 ? left : left.slice(0, semiIdx)).toUpperCase();
    const params = semiIdx === -1 ? "" : left.slice(semiIdx + 1);
    const value = line.slice(colonIdx + 1).replace(/\\n/g, "\n").replace(/\\,/g, ",").trim();
    current.push({ key, params, value });
  }

  return events;
}

function parseIcsDate(raw?: string, params = ""): Date | null {
  if (!raw) return null;
  const clean = raw.trim();
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (match) {
    const [, y, m, d, hh = "09", mm = "00", ss = "00", z] = match;
    const tzOffset = z ? "Z" : params.includes("Asia/Kolkata") ? "+05:30" : "+05:30";
    const iso = `${y}-${m}-${d}T${hh}:${mm}:${ss}${tzOffset}`;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const fallback = new Date(clean);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

function normalizeIcsObject(
  fields: Array<{ key: string; params: string; value: string }>,
  source: SourceDefaults,
): NormalizedExternalEvent | null {
  const get = (k: string) => fields.find((f) => f.key === k);
  const name = get("SUMMARY")?.value?.trim();
  const dtStart = get("DTSTART");
  const startsAt = parseIcsDate(dtStart?.value, dtStart?.params);
  if (!name || !startsAt) return null;
  const dtEnd = get("DTEND");
  const parsedEnd = parseIcsDate(dtEnd?.value, dtEnd?.params);
  const endsAt = parsedEnd && parsedEnd > startsAt ? parsedEnd : new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);
  const urlVal = get("URL")?.value;
  const externalUrl = urlVal && urlVal.startsWith("http") ? urlVal : source.url;
  const uid = get("UID")?.value;
  const externalId = uid || stableId(`${source.slug}:${name}:${startsAt.toISOString()}`);
  const location = get("LOCATION")?.value || "";
  const description = get("DESCRIPTION")?.value || `External calendar event from ${source.name}.`;
  const isCancelled = get("STATUS")?.value?.toUpperCase() === "CANCELLED";

  const hasVerifiedCoordinates = source.defaultLatitude !== null && source.defaultLongitude !== null;

  const category = inferCategory(name, get("CATEGORIES")?.value ?? "");
  const venueName = (location || source.defaultCity || "External Venue").slice(0, 180);

  return {
    externalId: externalId.slice(0, 250),
    externalUrl: externalUrl.slice(0, 790),
    ticketUrl: externalUrl.slice(0, 790),
    locality: source.defaultCity ?? null,
    externalPriceMax: null,
    ticketOptions: null,
    seatingPreviewLayout: inferPreviewLayout(venueName, category),
    name: decodeHtmlEntities(name).slice(0, 180),
    description: decodeHtmlEntities(description),
    category,
    venueName,
    venueAddress: (location || source.defaultCity || "See official source").slice(0, 300),
    city: source.defaultCity || "India",
    country: source.defaultCountry || "India",
    timezone: source.defaultTimezone || "Asia/Kolkata",
    latitude: source.defaultLatitude ?? 20.5937,
    longitude: source.defaultLongitude ?? 78.9629,
    hasVerifiedCoordinates,
    startsAt,
    endsAt,
    ticketPrice: 0,
    priceKnown: false,
    isCancelled,
    organizerName: source.name,
  };
}

export function parseRssEvents(xmlText: string, source: SourceDefaults): NormalizedExternalEvent[] {
  const $ = cheerio.load(xmlText, { xmlMode: true });
  const events: NormalizedExternalEvent[] = [];

  $("item, entry").each((_idx, el) => {
    const node = $(el);
    const name = node.find("title").first().text().trim();
    const link = node.find("link").first().text().trim() || node.find("link").first().attr("href") || source.url;
    const description = node.find("description, summary, content").first().text().replace(/<[^>]+>/g, " ").trim();
    const rawDate = node.find("ev\\:startdate, startdate, pubDate, updated, published").first().text().trim();
    if (!name || !rawDate) return;
    const startsAt = new Date(rawDate);
    if (Number.isNaN(startsAt.getTime())) return;
    const endsAt = new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);
    const guid = node.find("guid, id").first().text().trim() || stableId(`${source.slug}:${name}:${startsAt.toISOString()}`);

    const category = inferCategory(name, "");
    events.push({
      externalId: guid.slice(0, 250),
      externalUrl: (link.startsWith("http") ? link : source.url).slice(0, 790),
      ticketUrl: (link.startsWith("http") ? link : source.url).slice(0, 790),
      locality: source.defaultCity ?? null,
      externalPriceMax: null,
      ticketOptions: null,
      seatingPreviewLayout: inferPreviewLayout(source.defaultCity ?? "", category),
      name: decodeHtmlEntities(name).slice(0, 180),
      description: decodeHtmlEntities(description) || `External feed event from ${source.name}.`,
      category,
      venueName: source.defaultCity ? `${source.defaultCity} Venue` : "External Venue",
      venueAddress: source.defaultCity || "See official source",
      city: source.defaultCity || "India",
      country: source.defaultCountry || "India",
      timezone: source.defaultTimezone || "Asia/Kolkata",
      latitude: source.defaultLatitude ?? 20.5937,
      longitude: source.defaultLongitude ?? 78.9629,
      hasVerifiedCoordinates: false,
      startsAt,
      endsAt,
      ticketPrice: 0,
      priceKnown: false,
      organizerName: source.name,
    });
  });

  return events;
}

export function parseApiJsonEvents(payload: unknown, source: SourceDefaults): NormalizedExternalEvent[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? ((payload as Record<string, unknown>).events ?? (payload as Record<string, unknown>).data ?? [])
      : [];
  if (!Array.isArray(list)) return [];

  const events: NormalizedExternalEvent[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const rawName = String(item.name ?? item.title ?? "").trim();
    const name = decodeHtmlEntities(rawName);
    const startRaw = String(item.startsAt ?? item.startDate ?? item.start_date ?? item.date ?? "");
    const startsAt = parseFlexibleDate(startRaw, source.defaultTimezone || "Asia/Kolkata");
    if (!name || !startsAt) continue;

    const endRaw = String(item.endsAt ?? item.endDate ?? item.end_date ?? "");
    const parsedEnd = endRaw ? parseFlexibleDate(endRaw, source.defaultTimezone || "Asia/Kolkata") : null;
    const endsAt = parsedEnd && parsedEnd > startsAt
      ? parsedEnd
      : new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);

    const venueObj = (item.venue && typeof item.venue === "object" ? item.venue : {}) as Record<string, unknown>;
    const imageObj = (item.image && typeof item.image === "object" ? item.image : {}) as Record<string, unknown>;
    const categoriesArr = Array.isArray(item.categories) ? item.categories as Array<Record<string, unknown>> : [];

    const externalUrl = typeof item.url === "string" && item.url.startsWith("http") ? item.url : source.url;
    const externalId = String(item.id ?? item.externalId ?? stableId(`${source.slug}:${name}:${startsAt.toISOString()}`));

    const rawLat = item.latitude ?? item.lat ?? venueObj.geo_lat;
    const rawLon = item.longitude ?? item.lon ?? venueObj.geo_lng;
    const parsedLat = Number(rawLat);
    const parsedLon = Number(rawLon);
    const hasVerifiedCoordinates = (rawLat !== undefined && rawLon !== undefined
      && Number.isFinite(parsedLat) && Number.isFinite(parsedLon) && (parsedLat !== 0 || parsedLon !== 0))
      || (source.defaultLatitude !== null && source.defaultLongitude !== null);

    const latitude = (rawLat !== undefined && rawLon !== undefined && Number.isFinite(parsedLat) && Number.isFinite(parsedLon) && (parsedLat !== 0 || parsedLon !== 0))
      ? parsedLat
      : (source.defaultLatitude ?? 20.5937);
    const longitude = (rawLat !== undefined && rawLon !== undefined && Number.isFinite(parsedLat) && Number.isFinite(parsedLon) && (parsedLat !== 0 || parsedLon !== 0))
      ? parsedLon
      : (source.defaultLongitude ?? 78.9629);

    const rawCost = item.ticketPrice ?? item.price ?? item.cost;
    const costStr = rawCost !== undefined && rawCost !== null ? String(rawCost).replace(/[^\d.]/g, "") : "";
    const parsedPrice = costStr ? Number(costStr) : NaN;
    const priceKnown = Number.isFinite(parsedPrice) && parsedPrice >= 0;
    const ticketPrice = priceKnown ? parsedPrice : 0;

    const rawDesc = String(item.description ?? item.excerpt ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const catName = String(item.category ?? categoriesArr[0]?.name ?? "");
    const rawCity = String(item.city ?? venueObj.city ?? source.defaultCity ?? "India").trim();
    const city = normalizeCityName(rawCity);

    const category = inferCategory(name, catName);
    const venueName = decodeHtmlEntities(String(item.venueName ?? venueObj.venue ?? (typeof item.venue === "string" ? item.venue : "") ?? source.defaultCity ?? "External Venue")).slice(0, 180);

    events.push({
      externalId: externalId.slice(0, 250),
      externalUrl: externalUrl.slice(0, 790),
      ticketUrl: externalUrl.slice(0, 790),
      locality: city.slice(0, 120),
      externalPriceMax: null,
      ticketOptions: null,
      seatingPreviewLayout: inferPreviewLayout(venueName, category),
      name: name.slice(0, 180),
      description: decodeHtmlEntities(rawDesc) || `Public event from ${source.name}.`,
      category,
      venueName,
      venueAddress: decodeHtmlEntities(String(item.venueAddress ?? venueObj.address ?? item.address ?? source.defaultCity ?? "See official source")).slice(0, 300),
      city: city.slice(0, 100),
      country: String(item.country ?? venueObj.country ?? source.defaultCountry ?? "India").slice(0, 100),
      timezone: String(item.timezone ?? source.defaultTimezone ?? "Asia/Kolkata").slice(0, 80),
      latitude,
      longitude,
      hasVerifiedCoordinates,
      startsAt,
      endsAt,
      ticketPrice,
      priceKnown,
      imageUrl: typeof item.imageUrl === "string" ? item.imageUrl : typeof imageObj.url === "string" ? imageObj.url : null,
      organizerName: String(item.organizerName ?? source.name).slice(0, 160),
    });
  }
  return events;
}

export async function ingestNormalizedEvents(sourceId: string, normalized: NormalizedExternalEvent[]) {
  const now = new Date();
  const upcoming = normalized.filter((e) => e.endsAt > now);
  let imported = 0;

  for (const item of upcoming) {
    const code = `EXT-${createHash("sha256").update(`${sourceId}:${item.externalId}`).digest("hex").slice(0, 12).toUpperCase()}`;
    const fingerprint = computeEventFingerprint(item.name, item.startsAt, item.venueName || item.city);
    const nextStatus = item.isCancelled ? EventStatus.CANCELLED : EventStatus.PUBLISHED;

    // Cross-source fingerprint dedupe: merge richest fields & keep all source attributions
    const fpMatch = await prisma.event.findFirst({
      where: { fingerprint, sourceId: { not: sourceId } },
      select: { id: true, imageUrl: true, description: true, sourceAttributions: true },
    });
    if (fpMatch) {
      const prevAttrs = Array.isArray(fpMatch.sourceAttributions) ? (fpMatch.sourceAttributions as Array<Record<string, unknown>>) : [];
      const nextAttrs = [
        ...prevAttrs.filter((a) => a.sourceId !== sourceId),
        { sourceId, externalUrl: item.externalUrl, organizerName: item.organizerName, lastVerifiedAt: now.toISOString() },
      ];
      await prisma.event.update({
        where: { id: fpMatch.id },
        data: {
          imageUrl: fpMatch.imageUrl ?? item.imageUrl ?? null,
          posterUrl: fpMatch.imageUrl ?? item.imageUrl ?? null,
          description: item.description.length > fpMatch.description.length ? item.description : fpMatch.description,
          sourceAttributions: nextAttrs as Prisma.InputJsonValue,
          lastSeenAt: now,
          lastVerifiedAt: now,
        },
      });
      imported += 1;
      continue;
    }
    const saved = await prisma.event.upsert({
      where: { sourceId_externalId: { sourceId, externalId: item.externalId } },
      create: {
        code,
        fingerprint,
        posterUrl: item.imageUrl ?? null,
        posterSource: item.imageUrl ? item.organizerName : null,
        name: item.name,
        description: item.description,
        category: item.category,
        venueName: item.venueName,
        venueAddress: item.venueAddress,
        city: item.city,
        country: item.country,
        timezone: item.timezone,
        latitude: item.latitude,
        longitude: item.longitude,
        hasVerifiedCoordinates: item.hasVerifiedCoordinates,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        ticketPrice: new Prisma.Decimal(item.ticketPrice.toFixed(2)),
        priceMax: item.externalPriceMax !== null ? new Prisma.Decimal(item.externalPriceMax.toFixed(2)) : null,
        priceKnown: item.priceKnown,
        isPriceEstimated: false,
        ticketOptions: item.ticketOptions ?? Prisma.JsonNull,
        seatingPreviewLayout: item.seatingPreviewLayout,
        locality: item.locality,
        totalSeats: 0,
        availableSeats: 0,
        status: nextStatus,
        imageUrl: item.imageUrl ?? null,
        organizerName: item.organizerName,
        cancellationPolicy: "External listing. Check the original event page for booking and cancellation terms.",
        isDemo: false,
        sourceType: EventSourceType.EXTERNAL,
        sourceId,
        externalId: item.externalId,
        externalUrl: item.externalUrl,
        ticketUrl: item.ticketUrl,
        verificationStatus: EventVerificationStatus.VERIFIED,
        venueLayoutType: VenueLayoutType.GENERAL_ADMISSION,
        lastSeenAt: now,
        lastVerifiedAt: now,
      },
      update: {
        fingerprint,
        posterUrl: item.imageUrl ?? null,
        name: item.name,
        description: item.description,
        category: item.category,
        venueName: item.venueName,
        venueAddress: item.venueAddress,
        city: item.city,
        country: item.country,
        timezone: item.timezone,
        latitude: item.latitude,
        longitude: item.longitude,
        hasVerifiedCoordinates: item.hasVerifiedCoordinates,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        ticketPrice: new Prisma.Decimal(item.ticketPrice.toFixed(2)),
        priceMax: item.externalPriceMax !== null ? new Prisma.Decimal(item.externalPriceMax.toFixed(2)) : null,
        priceKnown: item.priceKnown,
        ticketOptions: item.ticketOptions ?? Prisma.JsonNull,
        seatingPreviewLayout: item.seatingPreviewLayout,
        locality: item.locality,
        status: nextStatus,
        imageUrl: item.imageUrl ?? null,
        organizerName: item.organizerName,
        externalUrl: item.externalUrl,
        ticketUrl: item.ticketUrl,
        verificationStatus: EventVerificationStatus.VERIFIED,
        lastSeenAt: now,
        lastVerifiedAt: now,
      },
    });
    imported += 1;
    void syncEventEmbeddings(saved.id).catch(() => {});
  }

  apiCache.delete("event-stats");
  if (imported > 0) {
    eventStreamEmitter.emit("ingested", { count: imported, sourceId });
  }

  await prisma.eventSource.update({
    where: { id: sourceId },
    data: {
      lastSyncedAt: now,
      lastSyncStatus: `Synced ${imported} upcoming events`,
      lastSyncCount: imported,
      consecutiveFailures: 0,
    },
  });

  return { imported, totalParsed: normalized.length };
}

const inFlightSources = new Set<string>();
const sourceContentHashes = new Map<string, string>();

export async function syncEventSource(sourceId: string) {
  if (inFlightSources.has(sourceId)) {
    return { imported: 0, totalParsed: 0, skippedInFlight: true };
  }
  inFlightSources.add(sourceId);
  try {
    const source = await prisma.eventSource.findUnique({ where: { id: sourceId } });
    if (!source) throw new HttpError(404, "SOURCE_NOT_FOUND", "Event source could not be found.");
    if (!source.enabled) throw new HttpError(409, "SOURCE_DISABLED", "This event source is disabled.");

    if (source.kind === EventSourceKind.TICKETMASTER) {
      const normalized = await fetchTicketmasterIndiaEvents(source.defaultCity ?? undefined);
      return ingestNormalizedEvents(source.id, normalized);
    }
    if (source.kind === EventSourceKind.WIKIDATA) {
      const normalized = await fetchWikidataIndianFestivals();
      return ingestNormalizedEvents(source.id, normalized);
    }

    const url = assertSafeSourceUrl(source.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);

    let bodyText = "";
    try {
      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { "User-Agent": "TICKORA-EventDiscovery/1.0 (+https://tickora.local)" },
      });
      if (!res.ok) {
        throw new HttpError(502, "SOURCE_FETCH_FAILED", `Source responded with HTTP ${res.status}.`);
      }
      bodyText = await res.text();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Fetch error";
      await prisma.eventSource.update({
        where: { id: sourceId },
        data: {
          lastSyncedAt: new Date(),
          lastSyncStatus: `Error: ${msg.slice(0, 180)}`,
          lastSyncCount: 0,
          consecutiveFailures: { increment: 1 },
        },
      });
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, "SOURCE_FETCH_FAILED", `Could not fetch event source: ${msg}`);
    } finally {
      clearTimeout(timer);
    }

    const bodyHash = createHash("sha256").update(bodyText).digest("hex");
    if (sourceContentHashes.get(sourceId) === bodyHash) {
      await prisma.eventSource.update({
        where: { id: sourceId },
        data: { lastSyncedAt: new Date(), lastSyncStatus: "Unchanged (cached hash match)", consecutiveFailures: 0 },
      });
      return { imported: 0, totalParsed: 0, unchanged: true };
    }

    let normalized: NormalizedExternalEvent[] = [];
    if (source.kind === EventSourceKind.HTML_JSONLD) normalized = parseJsonLdEvents(bodyText, source);
    else if (source.kind === EventSourceKind.ICS) normalized = parseIcsEvents(bodyText, source);
    else if (source.kind === EventSourceKind.RSS) normalized = parseRssEvents(bodyText, source);
    else normalized = parseApiJsonEvents(JSON.parse(bodyText), source);

    const result = await ingestNormalizedEvents(source.id, normalized);
    sourceContentHashes.set(sourceId, bodyHash);

    // Mark events from this source that were not seen for >48h as UNVERIFIED (stale) without deleting valid records
    const staleCutoff = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await prisma.event.updateMany({
      where: {
        sourceId: source.id,
        sourceType: EventSourceType.EXTERNAL,
        status: EventStatus.PUBLISHED,
        lastSeenAt: { lt: staleCutoff },
      },
      data: { verificationStatus: EventVerificationStatus.UNVERIFIED },
    });

    return result;
  } finally {
    inFlightSources.delete(sourceId);
  }
}

export async function syncEventSourceWithRetry(sourceId: string, maxRetries = 2) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await syncEventSource(sourceId);
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
      }
    }
  }
  throw lastError;
}

export async function syncAllEnabledSources() {
  const sources = await prisma.eventSource.findMany({ where: { enabled: true }, select: { id: true, slug: true } });
  const summary: Array<{ slug: string; ok: boolean; imported?: number; error?: string }> = [];
  for (const s of sources) {
    try {
      const res = await syncEventSourceWithRetry(s.id, 1);
      summary.push({ slug: s.slug, ok: true, imported: res.imported });
    } catch (error) {
      summary.push({ slug: s.slug, ok: false, error: error instanceof Error ? error.message : "Sync failed" });
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return summary;
}

function stableId(input: string): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 32);
}

function parseFlexibleDate(raw: string, _timezone: string): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // WordPress Tribe format: "2026-12-14 18:30:00"
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed.replace(" ", "T")}+05:30`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function normalizeCityName(raw: string): string {
  const cleaned = raw.split(",")[0]!.trim();
  const lower = cleaned.toLowerCase();
  if (lower === "bangalore" || lower === "bengaluru") return "Bengaluru";
  if (lower === "new delhi" || lower === "delhi") return "Delhi";
  if (lower === "bombay" || lower === "mumbai") return "Mumbai";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function inferPreviewLayout(venueName: string, category: string): VenueLayoutType {
  const text = `${venueName} ${category}`.toLowerCase();
  if (/cinema|pvr|inox|screen|film|movie/.test(text)) return VenueLayoutType.CINEMA;
  if (/stadium|arena|ground|sports/.test(text)) return VenueLayoutType.STADIUM;
  if (/theatre|theater|playhouse|stage/.test(text)) return VenueLayoutType.THEATRE;
  if (/concert|music|amphitheatre|festival/.test(text)) return VenueLayoutType.CONCERT;
  if (/auditorium|centre|center|institute|hall|conference|meetup/.test(text)) return VenueLayoutType.AUDITORIUM;
  return VenueLayoutType.GENERAL_ADMISSION;
}

export async function triggerBackgroundRefreshIfStale(city?: string) {
  if (process.env.NODE_ENV === "test") return;
  const staleCutoff = new Date(Date.now() - 30 * 60 * 1000);
  const staleSources = await prisma.eventSource.findMany({
    where: {
      enabled: true,
      ...(city ? { defaultCity: { equals: city, mode: "insensitive" } } : {}),
      OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: staleCutoff } }],
    },
    select: { id: true },
    take: 3,
  });
  if (staleSources.length === 0) return;
  setImmediate(() => {
    void Promise.allSettled(staleSources.map((s) => syncEventSourceWithRetry(s.id, 1)));
  });
}

function inferCategory(name: string, rawCategory: string): string {
  const text = `${name} ${rawCategory}`.toLowerCase();
  if (/music|concert|jazz|sarangi|piano|band|acoustic|dj|symphony/.test(text)) return "concert";
  if (/comedy|stand-up|standup|improv/.test(text)) return "comedy";
  if (/theatre|theater|play|drama|stage|natak/.test(text)) return "theatre";
  if (/film|cinema|movie|screening/.test(text)) return "film";
  if (/cricket|football|run|marathon|sports|fitness|badminton/.test(text)) return "sports";
  if (/festival|jatre|carnival|utsav/.test(text)) return "festival";
  if (/exhibition|art|gallery|museum|printmaking/.test(text)) return "exhibition";
  if (/tech|ai|developer|open source|rust|python|cloud|meetup|summit|conference|hack/.test(text)) return "conference";
  if (/workshop|bootcamp|class|training/.test(text)) return "workshop";
  if (/talk|lecture|book|history|literature|discussion/.test(text)) return "cultural";
  return "cultural";
}
