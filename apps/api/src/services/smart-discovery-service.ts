import { EventStatus, Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { triggerBackgroundRefreshIfStale } from "./event-ingestion-service.js";

export type DiscoveryContext = {
  city?: string;
  categories?: string[];
  keywords?: string[];
  minPrice?: number;
  maxPrice?: number;
  freeOnly?: boolean;
  dateLabel?: string;
  fromIso?: string;
  toIso?: string;
  groupSize?: number;
  venuePreference?: string;
  sourceType?: "EXTERNAL" | "DEMO" | "INTERNAL";
};

const CITY_ALIASES: Record<string, string> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  bom: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  pune: "Pune",
  pnq: "Pune",
  chennai: "Chennai",
  madras: "Chennai",
  maa: "Chennai",
  kolkata: "Kolkata",
  calcutta: "Kolkata",
  ccu: "Kolkata",
  jaipur: "Jaipur",
  ahmedabad: "Ahmedabad",
  kochi: "Kochi",
  cochin: "Kochi",
  chandigarh: "Chandigarh",
  goa: "Goa",
  lucknow: "Lucknow",
  indore: "Indore",
  nagpur: "Nagpur",
  varanasi: "Varanasi",
};

const CATEGORY_MAP: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /\b(concerts?|music|live music|gigs?|jazz|indie|acoustic|bands?|singer|sarangi|piano)\b/i, category: "concert" },
  { pattern: /\b(comedy|standup|stand-up|laugh|improv|comics?)\b/i, category: "comedy" },
  { pattern: /\b(theatre|theater|plays?|drama|stage|natak)\b/i, category: "theatre" },
  { pattern: /\b(films?|cinema|movies?|screenings?|documentar(?:y|ies))\b/i, category: "film" },
  { pattern: /\b(tech|ai|ml|cloud|aws|developer|coding|hackathons?|startups?|conferences?|summits?|meetups?|software|data)\b/i, category: "conference" },
  { pattern: /\b(art|exhibitions?|galler(?:y|ies)|museums?|painting|design)\b/i, category: "exhibition" },
  { pattern: /\b(cultural|talks?|lectures?|literature|books?|history|heritage|poetry)\b/i, category: "cultural" },
  { pattern: /\b(sports?|cricket|football|runs?|marathons?|fitness|match(?:es)?)\b/i, category: "sports" },
  { pattern: /\b(festivals?|carnivals?|utsav|jatre)\b/i, category: "festival" },
  { pattern: /\b(workshops?|bootcamps?|class(?:es)?|training|learn)\b/i, category: "workshop" },
  { pattern: /\b(food|dining|culinary|tasting|street food)\b/i, category: "food" },
  { pattern: /\b(family|kids|children)\b/i, category: "family" },
  { pattern: /\b(wellness|yoga|meditation|breath)\b/i, category: "wellness" },
];

const STOP_WORDS = new Set([
  "i", "want", "to", "find", "show", "me", "events", "event", "in", "at", "on", "for", "with", "under", "below",
  "above", "between", "and", "or", "the", "a", "an", "this", "next", "weekend", "today", "tonight", "tomorrow",
  "week", "month", "free", "cheap", "budget", "tickets", "ticket", "people", "persons", "friends", "around",
  "near", "anything", "something", "good", "best", "make", "it", "instead", "also", "only", "real", "demo",
]);

export function parseNaturalLanguageQuery(rawQuery: string, previous?: DiscoveryContext, now = new Date()): DiscoveryContext {
  const query = rawQuery.trim();
  const lower = query.toLowerCase();

  if (!query || /^(reset|clear|start over)$/i.test(lower)) {
    return {};
  }

  const next: DiscoveryContext = previous ? { ...previous } : {};

  // City extraction (check multi-word aliases first)
  for (const [alias, canonical] of Object.entries(CITY_ALIASES).sort((a, b) => b[0].length - a[0].length)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) {
      next.city = canonical;
      break;
    }
  }

  // Category extraction (supports multiple categories)
  const matchedCategories = CATEGORY_MAP.filter((entry) => entry.pattern.test(lower)).map((entry) => entry.category);
  if (matchedCategories.length > 0) {
    next.categories = Array.from(new Set(matchedCategories));
  }

  // Date / time extraction
  if (/\b(today|tonight)\b/i.test(lower)) {
    const start = new Date(now);
    if (/tonight/i.test(lower)) start.setHours(17, 0, 0, 0);
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    next.dateLabel = /tonight/i.test(lower) ? "tonight" : "today";
    next.fromIso = start.toISOString();
    next.toIso = end.toISOString();
  } else if (/\btomorrow\b/i.test(lower)) {
    const start = new Date(now);
    start.setDate(start.getDate() + 1);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setHours(23, 59, 59, 999);
    next.dateLabel = "tomorrow";
    next.fromIso = start.toISOString();
    next.toIso = end.toISOString();
  } else if (/\b(this weekend|weekend|saturday|sunday)\b/i.test(lower)) {
    const start = new Date(now);
    const daysUntilSat = (6 - start.getDay() + 7) % 7;
    start.setDate(start.getDate() + daysUntilSat);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    end.setHours(23, 59, 59, 999);
    next.dateLabel = "this weekend";
    next.fromIso = start.toISOString();
    next.toIso = end.toISOString();
  } else if (/\b(this week|next 7 days|next week)\b/i.test(lower)) {
    const start = new Date(now);
    const end = new Date(now);
    end.setDate(end.getDate() + 7);
    end.setHours(23, 59, 59, 999);
    next.dateLabel = "next 7 days";
    next.fromIso = start.toISOString();
    next.toIso = end.toISOString();
  } else if (/\bthis month\b/i.test(lower)) {
    const start = new Date(now);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    next.dateLabel = "this month";
    next.fromIso = start.toISOString();
    next.toIso = end.toISOString();
  }

  // Budget & price extraction
  const betweenMatch = lower.match(/between\s*(?:₹|rs\.?\s*)?(\d[\d,]*)\s*(?:and|to|-)\s*(?:₹|rs\.?\s*)?(\d[\d,]*)/i);
  const underMatch = lower.match(/(?:under|below|less than|max(?:imum)?|budget(?: of)?|up to|upto)\s*(?:₹|rs\.?\s*)?(\d[\d,]*)/i);
  const rupeeMatch = lower.match(/(?:₹|rs\.?\s*)(\d[\d,]*)/i);

  if (/\bfree\b/i.test(lower)) {
    next.freeOnly = true;
    next.maxPrice = 0;
    delete next.minPrice;
  } else if (betweenMatch) {
    next.freeOnly = false;
    next.minPrice = Number(betweenMatch[1]!.replaceAll(",", ""));
    next.maxPrice = Number(betweenMatch[2]!.replaceAll(",", ""));
  } else if (underMatch) {
    next.freeOnly = false;
    next.maxPrice = Number(underMatch[1]!.replaceAll(",", ""));
  } else if (rupeeMatch) {
    next.freeOnly = false;
    next.maxPrice = Number(rupeeMatch[1]!.replaceAll(",", ""));
  } else if (/\b(cheap|budget-friendly|budget|affordable)\b/i.test(lower)) {
    next.freeOnly = false;
    next.maxPrice = 1000;
  }

  // Group size extraction
  const groupMatch = lower.match(/(?:for\s+(\d+)|(\d+)\s+(?:tickets|seats|people|persons|friends))/i);
  if (groupMatch) {
    next.groupSize = Math.min(10, Math.max(1, Number(groupMatch[1] ?? groupMatch[2])));
  } else if (/\bcouple\b/i.test(lower)) {
    next.groupSize = 2;
  } else if (/\bfamily\b/i.test(lower)) {
    next.groupSize = 4;
  }

  // Source preference
  if (/\b(real|external|live)\b/i.test(lower)) next.sourceType = "EXTERNAL";
  else if (/\b(demo|seat map|seatmap)\b/i.test(lower)) next.sourceType = "DEMO";

  // Remaining meaningful keywords
  const tokens = lower
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && !CITY_ALIASES[t] && !/^\d+$/.test(t));
  if (tokens.length > 0 && !previous) {
    next.keywords = Array.from(new Set(tokens)).slice(0, 5);
  } else if (tokens.length > 0 && matchedCategories.length === 0 && !underMatch && !betweenMatch) {
    next.keywords = Array.from(new Set(tokens)).slice(0, 5);
  }

  return next;
}

export async function runSmartDiscovery(params: {
  query: string;
  previousContext?: DiscoveryContext;
  limit?: number;
}) {
  const now = new Date();
  const context = parseNaturalLanguageQuery(params.query, params.previousContext, now);
  const limit = Math.min(36, Math.max(1, params.limit ?? 18));

  // Trigger non-blocking background refresh if city/global sources are stale
  void triggerBackgroundRefreshIfStale(context.city);

  const where: Prisma.EventWhereInput = {
    status: EventStatus.PUBLISHED,
    startsAt: {
      gte: context.fromIso ? new Date(Math.max(now.getTime(), new Date(context.fromIso).getTime())) : now,
      ...(context.toIso ? { lte: new Date(context.toIso) } : {}),
    },
    ...(context.city ? { city: { contains: context.city, mode: "insensitive" } } : {}),
    ...(context.sourceType ? { sourceType: context.sourceType } : {}),
    ...(context.categories && context.categories.length > 0
      ? { category: { in: context.categories, mode: "insensitive" } }
      : {}),
    ...(context.groupSize ? { OR: [{ sourceType: "EXTERNAL" }, { availableSeats: { gte: context.groupSize } }] } : {}),
    ...(context.maxPrice !== undefined
      ? {
          OR: [
            { priceKnown: true, ticketPrice: { lte: context.maxPrice } },
            ...(context.maxPrice > 0 ? [{ sourceType: "EXTERNAL" as const, priceKnown: false }] : []),
          ],
        }
      : {}),
  };

  const candidates = await prisma.event.findMany({
    where,
    take: 80,
    orderBy: { startsAt: "asc" },
    include: {
      ticketTiers: { orderBy: { price: "asc" } },
      source: { select: { name: true, url: true, lastSyncedAt: true } },
    },
  });

  const ranked = candidates
    .map((event) => {
      let score = 50;
      const reasons: string[] = [];

      if (context.city && event.city.toLowerCase().includes(context.city.toLowerCase())) {
        score += 20;
        reasons.push(`In ${event.city}`);
      }
      if (context.categories?.some((c) => c.toLowerCase() === event.category.toLowerCase())) {
        score += 18;
        reasons.push(`Matches ${event.category}`);
      }
      if (context.dateLabel) {
        score += 12;
        reasons.push(`Fits ${context.dateLabel}`);
      }
      if (context.maxPrice !== undefined && event.priceKnown && Number(event.ticketPrice) <= context.maxPrice) {
        score += 15;
        reasons.push(Number(event.ticketPrice) === 0 ? "Free entry" : `Under ₹${context.maxPrice}`);
      }
      if (context.keywords && context.keywords.length > 0) {
        const hay = `${event.name} ${event.description} ${event.venueName} ${event.category}`.toLowerCase();
        const hits = context.keywords.filter((kw) => hay.includes(kw));
        if (hits.length > 0) {
          score += hits.length * 14;
          reasons.push(`Matches "${hits.join(", ")}"`);
        }
      }
      if (event.sourceType === "EXTERNAL") {
        score += 8;
        reasons.push("Real public listing");
      }
      if (event.imageUrl) score += 4;
      if (event.hasVerifiedCoordinates) score += 3;

      return { event, score, matchReasons: reasons.slice(0, 3) };
    })
    .sort((a, b) => b.score - a.score || a.event.startsAt.getTime() - b.event.startsAt.getTime())
    .slice(0, limit);

  // If fewer than 3 matches, fetch broadened alternatives
  let alternatives: Array<{ event: (typeof candidates)[number]; matchReasons: string[] }> = [];
  if (ranked.length < 3) {
    const existingIds = new Set(ranked.map((r) => r.event.id));
    const altRows = await prisma.event.findMany({
      where: {
        status: EventStatus.PUBLISHED,
        startsAt: { gt: now },
        id: { notIn: Array.from(existingIds) },
        ...(context.city ? { city: { contains: context.city, mode: "insensitive" } } : {}),
      },
      take: 4,
      orderBy: { startsAt: "asc" },
      include: {
        ticketTiers: { orderBy: { price: "asc" } },
        source: { select: { name: true, url: true, lastSyncedAt: true } },
      },
    });
    alternatives = altRows.map((event) => ({
      event,
      matchReasons: [context.city ? `Popular in ${event.city}` : "Upcoming highlight"],
    }));
  }

  return {
    interpretedContext: context,
    totalMatches: ranked.length,
    results: ranked.map((r) => ({ ...r.event, matchReasons: r.matchReasons })),
    alternatives: alternatives.map((a) => ({ ...a.event, matchReasons: a.matchReasons })),
  };
}

export async function getRelatedEvents(eventId: string) {
  const target = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true, city: true, category: true } });
  if (!target) return [];
  const now = new Date();
  return prisma.event.findMany({
    where: {
      id: { not: target.id },
      status: EventStatus.PUBLISHED,
      startsAt: { gt: now },
      OR: [
        { city: { equals: target.city, mode: "insensitive" } },
        { category: { equals: target.category, mode: "insensitive" } },
      ],
    },
    take: 4,
    orderBy: [{ startsAt: "asc" }],
    include: { ticketTiers: { orderBy: { price: "asc" } } },
  });
}
