import { EventStatus, Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { computeLocalEmbedding, cosineSimilarity } from "./embedding-service.js";
import { parseNaturalLanguageQuery, type DiscoveryContext } from "./smart-discovery-service.js";

export type HybridSearchOptions = {
  query: string;
  previousContext?: DiscoveryContext;
  limit?: number;
  latitude?: number;
  longitude?: number;
};

export async function hybridSearchEvents(options: HybridSearchOptions) {
  const now = new Date();
  const context = parseNaturalLanguageQuery(options.query, options.previousContext, now);
  const limit = Math.min(24, Math.max(1, options.limit ?? 10));

  const conditions: Prisma.Sql[] = [
    Prisma.sql`e.status = ${EventStatus.PUBLISHED}::"EventStatus"`,
    Prisma.sql`e.starts_at >= ${context.fromIso ? new Date(Math.max(now.getTime(), new Date(context.fromIso).getTime())) : now}`,
  ];
  if (context.toIso) conditions.push(Prisma.sql`e.starts_at <= ${new Date(context.toIso)}`);
  if (context.city) conditions.push(Prisma.sql`e.city ILIKE ${`%${context.city}%`}`);
  if (context.sourceType) conditions.push(Prisma.sql`e.source_type = ${context.sourceType}::"EventSourceType"`);
  if (context.categories && context.categories.length > 0) {
    conditions.push(Prisma.sql`LOWER(e.category) IN (${Prisma.join(context.categories.map((c) => c.toLowerCase()))})`);
  }
  if (context.maxPrice !== undefined) {
    conditions.push(
      context.maxPrice > 0
        ? Prisma.sql`((e.price_known = true AND e.ticket_price <= ${context.maxPrice}) OR (e.source_type = 'EXTERNAL' AND e.price_known = false))`
        : Prisma.sql`(e.price_known = true AND e.ticket_price = 0)`,
    );
  }
  if (context.groupSize) {
    conditions.push(Prisma.sql`(e.source_type = 'EXTERNAL' OR e.available_seats >= ${context.groupSize})`);
  }

  const whereSql = Prisma.join(conditions, " AND ");
  const cleanQuery = options.query.trim();

  // 1. Postgres FTS + pg_trgm candidate retrieval
  const ftsRows = cleanQuery
    ? await prisma.$queryRaw<Array<{ id: string; fts_rank: number; trgm_sim: number }>>(Prisma.sql`
        SELECT id, fts_rank, trgm_sim FROM (
          SELECT
            e.id,
            e.starts_at,
            ts_rank(
              to_tsvector('english', coalesce(e.name, '') || ' ' || coalesce(e.description, '') || ' ' || coalesce(e.venue_name, '') || ' ' || coalesce(e.city, '')),
              plainto_tsquery('english', ${cleanQuery})
            ) AS fts_rank,
            GREATEST(similarity(e.name, ${cleanQuery}), similarity(e.city, ${cleanQuery})) AS trgm_sim
          FROM events e
          WHERE ${whereSql}
        ) sub
        ORDER BY (sub.fts_rank * 2 + sub.trgm_sim) DESC, sub.starts_at ASC
        LIMIT 60
      `)
    : await prisma.$queryRaw<Array<{ id: string; fts_rank: number; trgm_sim: number }>>(Prisma.sql`
        SELECT e.id, 0::float8 AS fts_rank, 0::float8 AS trgm_sim
        FROM events e
        WHERE ${whereSql}
        ORDER BY e.starts_at ASC
        LIMIT 60
      `);

  const candidateIds = ftsRows.map((r) => r.id);
  if (candidateIds.length === 0) {
    return { context, results: [] as Array<Record<string, unknown>>, alternatives: await fallbackAlternatives(context, now) };
  }

  const events = await prisma.event.findMany({
    where: { id: { in: candidateIds } },
    include: {
      ticketTiers: { orderBy: { price: "asc" } },
      source: { select: { name: true, url: true, lastSyncedAt: true } },
      embeddings: { where: { chunkType: "summary" }, select: { embeddingJson: true } },
    },
  });

  // 2. Vector similarity ranking + Reciprocal Rank Fusion (RRF)
  const queryVec = cleanQuery ? computeLocalEmbedding(cleanQuery) : null;
  const ftsRankMap = new Map(ftsRows.map((r, idx) => [r.id, idx + 1]));

  const vecSorted = queryVec
    ? [...events]
        .map((ev) => {
          const emb = ev.embeddings[0]?.embeddingJson;
          const vec = Array.isArray(emb) ? (emb as number[]) : computeLocalEmbedding(`${ev.name} ${ev.category} ${ev.city} ${ev.venueName}`);
          return { id: ev.id, sim: cosineSimilarity(queryVec, vec) };
        })
        .sort((a, b) => b.sim - a.sim)
    : events.map((ev) => ({ id: ev.id, sim: 0 }));

  const vecRankMap = new Map(vecSorted.map((v, idx) => [v.id, idx + 1]));

  const scored = events
    .map((ev) => {
      const rFts = ftsRankMap.get(ev.id) ?? 60;
      const rVec = vecRankMap.get(ev.id) ?? 60;
      let rrf = 1 / (60 + rFts) + 1 / (60 + rVec);

      const reasons: string[] = [];
      if (context.city && ev.city.toLowerCase().includes(context.city.toLowerCase())) {
        rrf += 0.015;
        reasons.push(`In ${ev.city}`);
      }
      if (context.categories?.some((c) => c.toLowerCase() === ev.category.toLowerCase())) {
        rrf += 0.012;
        reasons.push(`Matches ${ev.category}`);
      }
      if (context.dateLabel) reasons.push(`Fits ${context.dateLabel}`);
      if (ev.sourceType === "EXTERNAL") {
        rrf += 0.004;
        reasons.push("Real public listing");
      } else if (ev.isDemo) {
        reasons.push("Demo seat-mapped");
      }
      if (options.latitude !== undefined && options.longitude !== undefined && ev.hasVerifiedCoordinates) {
        const km = haversineKm(options.latitude, options.longitude, ev.latitude, ev.longitude);
        if (km < 25) {
          rrf += 0.01;
          reasons.push(`${Math.round(km)} km away`);
        }
      }

      const { embeddings: _drop, ...publicEvent } = ev;
      return { event: { ...publicEvent, matchReasons: reasons.slice(0, 3) }, score: rrf };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.event);

  return {
    context,
    results: scored,
    alternatives: scored.length < 3 ? await fallbackAlternatives(context, now, new Set(scored.map((e) => e.id))) : [],
  };
}

async function fallbackAlternatives(context: DiscoveryContext, now: Date, exclude = new Set<string>()) {
  return prisma.event.findMany({
    where: {
      status: EventStatus.PUBLISHED,
      startsAt: { gt: now },
      id: { notIn: Array.from(exclude) },
      ...(context.city ? { city: { contains: context.city, mode: "insensitive" } } : {}),
    },
    take: 4,
    orderBy: { startsAt: "asc" },
    include: { ticketTiers: { orderBy: { price: "asc" } } },
  });
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
