import { EventStatus } from "@prisma/client";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { hybridSearchEvents } from "./hybrid-search-service.js";
import { llmRouter, type LLMRouter } from "./llm-router.js";
import type { DiscoveryContext } from "./smart-discovery-service.js";

const sessionMemory = new LRUCache<string, DiscoveryContext>({ max: 1000, ttl: 2 * 60 * 60 * 1000 });

export type GuideEventCard = {
  id: string;
  code: string;
  name: string;
  category: string;
  city: string;
  venueName: string;
  startsAt: string;
  timezone: string;
  ticketPrice: string;
  priceKnown: boolean;
  isDemo: boolean;
  sourceType: string;
  hasVerifiedCoordinates: boolean;
  latitude: number;
  longitude: number;
  imageUrl: string | null;
  posterUrl?: string | null;
  posterBlurhash?: string | null;
  organizerName: string;
  externalUrl: string | null;
  ticketUrl: string | null;
  matchReasons?: string[];
};

export type GuideStreamEvent =
  | { type: "step"; label: string }
  | { type: "answer"; text: string; provider: string | null }
  | { type: "cards"; cards: GuideEventCard[]; alternatives: GuideEventCard[]; context: DiscoveryContext }
  | { type: "done" };

const toolCallSchema = z.object({
  tool: z.enum([
    "search_events",
    "get_event",
    "compare_events",
    "events_nearby",
    "suggest_itinerary",
    "get_city_stats",
    "check_availability",
  ]),
  args: z.record(z.string(), z.unknown()).default({}),
});

export function sanitizeUserMessage(raw: string): string {
  return raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
}

export function sanitizeAssistantOutput(raw: string): string {
  return raw.replace(/<[^>]*>/g, " ").replace(/[ \t]+\n/g, "\n").trim().slice(0, 2000);
}

/**
 * Validates that every cited event ID in an LLM response actually came from tool results.
 */
export function validateCitedEventIds(text: string, allowedIds: Set<string>): { valid: boolean; unknownIds: string[] } {
  const uuidMatches = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi) ?? [];
  const unknownIds = uuidMatches.filter((id) => !allowedIds.has(id.toLowerCase()));
  return { valid: unknownIds.length === 0, unknownIds };
}

export async function runTickoraGuide(params: {
  sessionId: string;
  message: string;
  cityHint?: string;
  latitude?: number;
  longitude?: number;
  preferredProvider?: "auto" | "groq" | "gemini" | "openrouter";
  router?: LLMRouter;
  onEvent?: (ev: GuideStreamEvent) => void;
}) {
  const emit = params.onEvent ?? (() => {});
  const router = params.router ?? llmRouter;
  const cleanMsg = sanitizeUserMessage(params.message);
  if (!cleanMsg) {
    const emptyRes = { answer: "Ask me about upcoming events in any Indian city, budgets, dates, or itineraries.", cards: [], alternatives: [], context: {} };
    emit({ type: "answer", text: emptyRes.answer, provider: null });
    emit({ type: "done" });
    return emptyRes;
  }

  if (/^(reset|clear|start over)$/i.test(cleanMsg)) {
    sessionMemory.delete(params.sessionId);
  }
  const previousContext = sessionMemory.get(params.sessionId) ?? (params.cityHint ? { city: params.cityHint } : undefined);

  emit({ type: "step", label: "Searching TICKORA event catalog…" });

  // Always ground with hybrid search first so we have verified catalog results even if LLMs fail
  const primarySearch = await hybridSearchEvents({
    query: cleanMsg,
    previousContext,
    limit: 8,
    latitude: params.latitude,
    longitude: params.longitude,
  });

  sessionMemory.set(params.sessionId, primarySearch.context);

  const toolResultsMap = new Map<string, GuideEventCard>();
  for (const ev of [...primarySearch.results, ...primarySearch.alternatives]) {
    toolResultsMap.set(String(ev.id).toLowerCase(), toGuideCard(ev));
  }

  const cards = primarySearch.results.map(toGuideCard);
  const alternatives = primarySearch.alternatives.map(toGuideCard);

  // If no matches at all, decline honestly and offer alternatives
  if (cards.length === 0) {
    const declineMsg = alternatives.length > 0
      ? `I couldn't find exact upcoming matches for "${cleanMsg}" in our verified catalog. Here are ${alternatives.length} nearby upcoming alternatives you might like instead.`
      : `I couldn't find any upcoming events matching "${cleanMsg}" in the current TICKORA catalog. Try broadening the city, date, or category.`;
    emit({ type: "answer", text: declineMsg, provider: null });
    emit({ type: "cards", cards: [], alternatives, context: primarySearch.context });
    emit({ type: "done" });
    return { answer: declineMsg, cards: [], alternatives, context: primarySearch.context };
  }

  // Optional tool-calling / grounded composition via LLMRouter (max 4 steps, zero PII sent)
  let providerUsed: string | null = null;
  let finalAnswer: string | null = null;

  const catalogContext = cards.map((c) => ({
    id: c.id,
    name: c.name,
    category: c.category,
    city: c.city,
    venue: c.venueName,
    startsAt: c.startsAt,
    price: c.priceKnown ? (Number(c.ticketPrice) === 0 ? "Free" : `₹${c.ticketPrice}`) : "Check provider",
    type: c.isDemo ? "DEMO (simulated booking)" : "REAL (official provider redirect)",
    organizer: c.organizerName,
  }));

  const isItinerary = /\b(itinerary|plan|schedule|weekend plan)\b/i.test(cleanMsg);
  const taskType = isItinerary ? "itinerary" : "chat";

  // Tool-calling agent loop (up to 4 steps) if an LLM is configured
  const systemPrompt = [
    "You are Tickora Guide, an India-aware event discovery assistant.",
    "Rules:",
    "1. Use ONLY the verified event records provided in CATALOG_RESULTS. Never invent dates, venues, prices, or event IDs.",
    "2. Distinguish REAL events (official provider redirect) from DEMO events (simulated seat holds & QR).",
    "3. If price says 'Check provider', never say it is Free.",
    "4. Keep the reply concise (2-4 sentences) and helpful.",
    "5. If you need another tool lookup, reply ONLY with JSON: {\"tool\": \"get_city_stats\"|\"compare_events\"|\"check_availability\", \"args\": {...}}. Otherwise reply with your final helpful text.",
  ].join("\n");

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    { role: "user", content: `Question: ${cleanMsg}\n\nCATALOG_RESULTS:\n${JSON.stringify(catalogContext)}` },
  ];

  for (let step = 0; step < 4; step += 1) {
    const llmRes = await router.complete(taskType, messages, {
      temperature: 0.2,
      maxTokens: 1200,
      preferredProvider: params.preferredProvider,
    });
    if (!llmRes) break;

    const maybeTool = tryParseToolCall(llmRes.content);
    if (maybeTool) {
      emit({ type: "step", label: `Running ${maybeTool.tool.replaceAll("_", " ")}…` });
      const toolOutput = await executeTool(maybeTool.tool, maybeTool.args, toolResultsMap);
      messages.push({ role: "assistant", content: llmRes.content });
      messages.push({ role: "user", content: `TOOL_OUTPUT (${maybeTool.tool}): ${JSON.stringify(toolOutput)}` });
      continue;
    }

    const allowedIds = new Set(toolResultsMap.keys());
    const check = validateCitedEventIds(llmRes.content, allowedIds);
    if (check.valid) {
      finalAnswer = sanitizeAssistantOutput(llmRes.content);
      providerUsed = llmRes.provider;
    }
    break;
  }

  if (!finalAnswer) {
    finalAnswer = buildDeterministicSummary(cleanMsg, cards, primarySearch.context);
  }

  emit({ type: "answer", text: finalAnswer, provider: providerUsed });
  emit({ type: "cards", cards, alternatives, context: primarySearch.context });
  emit({ type: "done" });

  return { answer: finalAnswer, provider: providerUsed, cards, alternatives, context: primarySearch.context };
}

function tryParseToolCall(raw: string): z.infer<typeof toolCallSchema> | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const res = toolCallSchema.safeParse(parsed);
    return res.success ? res.data : null;
  } catch {
    return null;
  }
}

async function executeTool(
  tool: z.infer<typeof toolCallSchema>["tool"],
  args: Record<string, unknown>,
  toolResultsMap: Map<string, GuideEventCard>,
) {
  if (tool === "get_city_stats") {
    const counts = await prisma.event.groupBy({
      by: ["city"],
      _count: { id: true },
      where: { status: EventStatus.PUBLISHED, startsAt: { gt: new Date() } },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    });
    return counts.map((c) => ({ city: c.city, upcomingEvents: c._count.id }));
  }
  if (tool === "check_availability") {
    const id = typeof args.eventId === "string" ? args.eventId : "";
    const ev = await prisma.event.findUnique({
      where: { id },
      select: { id: true, isDemo: true, availableSeats: true, totalSeats: true },
    });
    if (!ev) return { error: "Event not found" };
    if (!ev.isDemo) return { note: "External event — live availability is on the official provider." };
    return { availableSeats: ev.availableSeats, totalSeats: ev.totalSeats };
  }
  if (tool === "compare_events" && Array.isArray(args.eventIds)) {
    const ids = args.eventIds.filter((x): x is string => typeof x === "string").slice(0, 3);
    return ids.map((id) => toolResultsMap.get(id.toLowerCase())).filter(Boolean);
  }
  return Array.from(toolResultsMap.values()).slice(0, 5);
}

function buildDeterministicSummary(query: string, cards: GuideEventCard[], context: DiscoveryContext): string {
  const realCount = cards.filter((c) => !c.isDemo).length;
  const demoCount = cards.filter((c) => c.isDemo).length;
  const scope = [
    context.city ? `in ${context.city}` : "across India",
    context.categories?.length ? `for ${context.categories.join(", ")}` : null,
    context.dateLabel ? context.dateLabel : null,
    context.maxPrice !== undefined ? (context.maxPrice === 0 ? "free entry" : `under ₹${context.maxPrice}`) : null,
  ].filter(Boolean).join(" ");

  return `I found ${cards.length} upcoming events ${scope} matching "${query}" (${realCount} real public listings and ${demoCount} TICKORA demo venues). Select any card below to highlight it on the map or preview tickets and seating.`;
}

function toGuideCard(ev: Record<string, unknown>): GuideEventCard {
  return {
    id: String(ev.id),
    code: String(ev.code),
    name: String(ev.name),
    category: String(ev.category),
    city: String(ev.city),
    venueName: String(ev.venueName),
    startsAt: ev.startsAt instanceof Date ? ev.startsAt.toISOString() : String(ev.startsAt),
    timezone: String(ev.timezone ?? "Asia/Kolkata"),
    ticketPrice: String(ev.ticketPrice ?? "0"),
    priceKnown: Boolean(ev.priceKnown ?? true),
    isDemo: Boolean(ev.isDemo),
    sourceType: String(ev.sourceType ?? "INTERNAL"),
    hasVerifiedCoordinates: Boolean(ev.hasVerifiedCoordinates ?? true),
    latitude: Number(ev.latitude ?? 20.5937),
    longitude: Number(ev.longitude ?? 78.9629),
    imageUrl: (ev.imageUrl as string | null) ?? null,
    posterUrl: (ev.posterUrl as string | null) ?? null,
    posterBlurhash: (ev.posterBlurhash as string | null) ?? null,
    organizerName: String(ev.organizerName ?? "TICKORA"),
    externalUrl: (ev.externalUrl as string | null) ?? null,
    ticketUrl: (ev.ticketUrl as string | null) ?? null,
    matchReasons: Array.isArray(ev.matchReasons) ? (ev.matchReasons as string[]) : undefined,
  };
}
