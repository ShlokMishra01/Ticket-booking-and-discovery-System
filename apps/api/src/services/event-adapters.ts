import { createHash } from "node:crypto";
import { VenueLayoutType } from "@prisma/client";
import { env } from "../config/env.js";
import type { NormalizedExternalEvent } from "./event-ingestion-service.js";

export function computeEventFingerprint(title: string, startsAt: Date, venueOrCity: string): string {
  const normTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const dateDay = startsAt.toISOString().slice(0, 10);
  const normLoc = venueOrCity.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return createHash("sha256").update(`${normTitle}|${dateDay}|${normLoc}`).digest("hex").slice(0, 40);
}

export async function fetchTicketmasterIndiaEvents(city?: string): Promise<NormalizedExternalEvent[]> {
  const apiKey = env.TICKETMASTER_API_KEY?.trim();
  if (!apiKey) return [];

  const params = new URLSearchParams({
    apikey: apiKey,
    countryCode: "IN",
    size: "25",
    sort: "date,asc",
    ...(city ? { city } : {}),
  });

  const res = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?${params.toString()}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return [];

  const json = (await res.json()) as {
    _embedded?: {
      events?: Array<{
        id: string;
        name: string;
        url?: string;
        dates?: { start?: { dateTime?: string } };
        images?: Array<{ url?: string; width?: number }>;
        priceRanges?: Array<{ min?: number; max?: number; currency?: string }>;
        classifications?: Array<{ segment?: { name?: string } }>;
        _embedded?: {
          venues?: Array<{
            name?: string;
            address?: { line1?: string };
            city?: { name?: string };
            location?: { latitude?: string; longitude?: string };
          }>;
        };
      }>;
    };
  };

  const list = json._embedded?.events ?? [];
  const results: NormalizedExternalEvent[] = [];

  for (const item of list) {
    const startIso = item.dates?.start?.dateTime;
    if (!startIso) continue;
    const startsAt = new Date(startIso);
    if (Number.isNaN(startsAt.getTime())) continue;
    const venue = item._embedded?.venues?.[0];
    const lat = Number(venue?.location?.latitude);
    const lon = Number(venue?.location?.longitude);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);
    const price = item.priceRanges?.[0];
    const poster = item.images?.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? null;

    results.push({
      externalId: `tm-${item.id}`,
      externalUrl: item.url ?? "https://www.ticketmaster.com",
      ticketUrl: item.url ?? null,
      locality: venue?.city?.name ?? city ?? null,
      externalPriceMax: price?.max ?? null,
      ticketOptions: price?.min !== undefined ? [{ name: "Standard", price: price.min, currency: price.currency ?? "INR" }] : null,
      seatingPreviewLayout: VenueLayoutType.CONCERT,
      name: item.name.slice(0, 180),
      description: `Official Ticketmaster listing for ${item.name}.`,
      category: (item.classifications?.[0]?.segment?.name ?? "concert").toLowerCase(),
      venueName: venue?.name ?? "Ticketmaster Venue",
      venueAddress: venue?.address?.line1 ?? venue?.city?.name ?? "India",
      city: venue?.city?.name ?? city ?? "India",
      country: "India",
      timezone: "Asia/Kolkata",
      latitude: hasCoords ? lat : 20.5937,
      longitude: hasCoords ? lon : 78.9629,
      hasVerifiedCoordinates: hasCoords,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 3 * 60 * 60 * 1000),
      ticketPrice: price?.min ?? 0,
      priceKnown: price?.min !== undefined,
      imageUrl: poster,
      organizerName: "Ticketmaster Discovery",
    });
  }
  return results;
}

/**
 * Queries Wikidata's free public SPARQL endpoint for major Indian cultural festivals
 * with verified dates and coordinates.
 */
export async function fetchWikidataIndianFestivals(): Promise<NormalizedExternalEvent[]> {
  const sparql = `
    SELECT ?item ?itemLabel ?date ?lat ?lon WHERE {
      ?item wdt:P31/wdt:P279* wd:Q132241 ;
            wdt:P17 wd:Q668 .
      OPTIONAL { ?item wdt:P585 ?date . }
      OPTIONAL {
        ?item wdt:P625 ?coord .
        BIND(geof:latitude(?coord) AS ?lat)
        BIND(geof:longitude(?coord) AS ?lon)
      }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    } LIMIT 15
  `;
  try {
    const res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`, {
      headers: { "User-Agent": "TICKORA-EventDiscovery/1.1 (+https://tickora.local)", Accept: "application/sparql-results+json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: { bindings?: Array<Record<string, { value?: string }>> };
    };
    const now = new Date();
    const out: NormalizedExternalEvent[] = [];
    for (const row of json.results?.bindings ?? []) {
      const name = row.itemLabel?.value?.trim();
      const rawDate = row.date?.value;
      const uri = row.item?.value;
      if (!name || !rawDate || !uri) continue;
      const startsAt = new Date(rawDate);
      if (Number.isNaN(startsAt.getTime()) || startsAt <= now) continue;
      const lat = Number(row.lat?.value);
      const lon = Number(row.lon?.value);
      const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);

      out.push({
        externalId: `wd-${uri.split("/").pop()}`,
        externalUrl: uri,
        ticketUrl: null,
        locality: "India",
        externalPriceMax: null,
        ticketOptions: null,
        seatingPreviewLayout: VenueLayoutType.GENERAL_ADMISSION,
        name: name.slice(0, 180),
        description: `Indian cultural festival indexed from Wikidata (${uri}).`,
        category: "festival",
        venueName: "Across India",
        venueAddress: "India",
        city: "India",
        country: "India",
        timezone: "Asia/Kolkata",
        latitude: hasCoords ? lat : 20.5937,
        longitude: hasCoords ? lon : 78.9629,
        hasVerifiedCoordinates: hasCoords,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 8 * 60 * 60 * 1000),
        ticketPrice: 0,
        priceKnown: false,
        imageUrl: null,
        organizerName: "Wikidata Cultural Index",
      });
    }
    return out;
  } catch {
    return [];
  }
}
