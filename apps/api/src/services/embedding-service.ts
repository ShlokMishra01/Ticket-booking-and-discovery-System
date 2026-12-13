import { createHash } from "node:crypto";
import { EventStatus } from "@prisma/client";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";

const EMBEDDING_DIM = 384;

/**
 * Computes a deterministic 384-dim L2-normalized embedding using token + character-trigram
 * feature hashing. Zero network/model download latency; optionally upgraded via Gemini or Ollama.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIM);
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").trim();
  const words = normalized.split(/\s+/).filter(Boolean);

  for (const word of words) {
    addHashedFeature(vec, `w:${word}`, 1.5);
    if (word.length >= 3) {
      for (let i = 0; i <= word.length - 3; i += 1) {
        addHashedFeature(vec, `g:${word.slice(i, i + 3)}`, 0.7);
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < EMBEDDING_DIM; i += 1) norm += vec[i]! * vec[i]!;
  norm = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}

function addHashedFeature(vec: Float64Array, feature: string, weight: number) {
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < feature.length; i += 1) {
    const c = feature.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 ^= c;
    h2 = Math.imul(h2, 2246822519);
  }
  const idx = Math.abs(h1) % EMBEDDING_DIM;
  const sign = (h2 & 1) === 0 ? 1 : -1;
  vec[idx] = (vec[idx] ?? 0) + sign * weight;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  if (env.GEMINI_API_KEY?.trim() && process.env.USE_GEMINI_EMBEDDINGS === "true") {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(env.GEMINI_API_KEY.trim())}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "models/text-embedding-004",
            content: { parts: [{ text: text.slice(0, 2000) }] },
            outputDimensionality: EMBEDDING_DIM,
          }),
          signal: AbortSignal.timeout(5_000),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as { embedding?: { values?: number[] } };
        if (json.embedding?.values?.length === EMBEDDING_DIM) return json.embedding.values;
      }
    } catch {
      // Fallback to local embedding
    }
  }
  return computeLocalEmbedding(text);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i += 1) dot += a[i]! * b[i]!;
  return dot;
}

export async function syncEventEmbeddings(eventId?: string) {
  const events = await prisma.event.findMany({
    where: {
      ...(eventId ? { id: eventId } : { status: EventStatus.PUBLISHED, startsAt: { gt: new Date() } }),
    },
    include: { ticketTiers: true },
    take: eventId ? 1 : 300,
  });

  let updated = 0;
  for (const event of events) {
    const chunks: Array<{ chunkType: string; text: string }> = [
      {
        chunkType: "summary",
        text: `${event.name} (${event.category}) in ${event.city}, ${event.country} at ${event.venueName} on ${event.startsAt.toISOString()}. ${event.isDemo ? "Demo event" : "Real public event"}.`,
      },
      {
        chunkType: "description",
        text: event.description.slice(0, 1200),
      },
      {
        chunkType: "venue",
        text: `${event.venueName}, ${event.venueAddress}, ${event.locality ?? event.city}, ${event.city}`,
      },
      {
        chunkType: "tickets",
        text: event.priceKnown
          ? `Price ₹${event.ticketPrice.toString()} ${event.ticketTiers.map((t) => `${t.name} ₹${t.price.toString()}`).join(", ")}`
          : `Price check official provider ${event.organizerName}`,
      },
    ];

    for (const chunk of chunks) {
      const contentHash = createHash("sha256").update(chunk.text).digest("hex");
      const existing = await prisma.eventEmbedding.findUnique({
        where: { eventId_chunkType: { eventId: event.id, chunkType: chunk.chunkType } },
        select: { contentHash: true },
      });
      if (existing?.contentHash === contentHash) continue;

      const vector = await generateEmbedding(chunk.text);
      await prisma.eventEmbedding.upsert({
        where: { eventId_chunkType: { eventId: event.id, chunkType: chunk.chunkType } },
        create: { eventId: event.id, chunkType: chunk.chunkType, contentHash, text: chunk.text, embeddingJson: vector },
        update: { contentHash, text: chunk.text, embeddingJson: vector },
      });
      updated += 1;
    }
  }
  return { eventsScanned: events.length, chunksUpdated: updated };
}
