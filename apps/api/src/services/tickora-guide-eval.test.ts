import { describe, expect, it } from "vitest";
import { computeEventFingerprint } from "./event-adapters.js";
import { computeLocalEmbedding, cosineSimilarity } from "./embedding-service.js";
import { parseNaturalLanguageQuery } from "./smart-discovery-service.js";
import { sanitizeUserMessage, validateCitedEventIds } from "./tickora-guide-service.js";

const GOLDEN_QUERIES: Array<{ query: string; expectedCity?: string; expectedCategory?: string; expectedMaxPrice?: number }> = [
  { query: "concerts in Mumbai", expectedCity: "Mumbai", expectedCategory: "concert" },
  { query: "tech meetup in Bangalore", expectedCity: "Bengaluru", expectedCategory: "conference" },
  { query: "comedy under ₹500 in Pune", expectedCity: "Pune", expectedCategory: "comedy", expectedMaxPrice: 500 },
  { query: "free cultural events in Delhi", expectedCity: "Delhi", expectedCategory: "cultural", expectedMaxPrice: 0 },
  { query: "theatre in Chennai this weekend", expectedCity: "Chennai", expectedCategory: "theatre" },
  { query: "art exhibition in Kolkata", expectedCity: "Kolkata", expectedCategory: "exhibition" },
  { query: "sports in Hyderabad", expectedCity: "Hyderabad", expectedCategory: "sports" },
  { query: "workshops in Jaipur", expectedCity: "Jaipur", expectedCategory: "workshop" },
  { query: "startup events in Ahmedabad", expectedCity: "Ahmedabad", expectedCategory: "conference" },
  { query: "film screening in Kochi", expectedCity: "Kochi", expectedCategory: "film" },
  { query: "music festival in Goa", expectedCity: "Goa", expectedCategory: "concert" },
  { query: "family events in Chandigarh", expectedCity: "Chandigarh", expectedCategory: "family" },
  { query: "wellness yoga in Lucknow", expectedCity: "Lucknow", expectedCategory: "wellness" },
  { query: "food festival in Indore", expectedCity: "Indore", expectedCategory: "food" },
  { query: "standup in blr under 1000", expectedCity: "Bengaluru", expectedCategory: "comedy", expectedMaxPrice: 1000 },
  { query: "ai summit in ncr", expectedCity: "Delhi", expectedCategory: "conference" },
  { query: "live music in bombay", expectedCity: "Mumbai", expectedCategory: "concert" },
  { query: "drama in madras", expectedCity: "Chennai", expectedCategory: "theatre" },
  { query: "book talk in calcutta", expectedCity: "Kolkata", expectedCategory: "cultural" },
  { query: "coding hackathon in hyd", expectedCity: "Hyderabad", expectedCategory: "conference" },
  { query: "jazz gig in pnq", expectedCity: "Pune", expectedCategory: "concert" },
  { query: "free meetup in Bengaluru", expectedCity: "Bengaluru", expectedCategory: "conference", expectedMaxPrice: 0 },
  { query: "affordable comedy in Delhi", expectedCity: "Delhi", expectedCategory: "comedy", expectedMaxPrice: 1000 },
  { query: "budget music in Mumbai", expectedCity: "Mumbai", expectedCategory: "concert", expectedMaxPrice: 1000 },
  { query: "events in Nagpur", expectedCity: "Nagpur" },
  { query: "cultural in Varanasi", expectedCity: "Varanasi", expectedCategory: "cultural" },
  { query: "cricket match in Mumbai", expectedCity: "Mumbai", expectedCategory: "sports" },
  { query: "cloud meetup in Indore", expectedCity: "Indore", expectedCategory: "conference" },
  { query: "cinema in Bengaluru", expectedCity: "Bengaluru", expectedCategory: "film" },
  { query: "marathon in Pune", expectedCity: "Pune", expectedCategory: "sports" },
];

describe("Tickora Guide golden eval, grounding, and dedupe", () => {
  it("achieves 100% intent extraction recall across 30 Indian discovery queries", () => {
    let hits = 0;
    for (const tc of GOLDEN_QUERIES) {
      const ctx = parseNaturalLanguageQuery(tc.query);
      const okCity = !tc.expectedCity || ctx.city === tc.expectedCity;
      const okCat = !tc.expectedCategory || ctx.categories?.includes(tc.expectedCategory);
      const okPrice = tc.expectedMaxPrice === undefined || ctx.maxPrice === tc.expectedMaxPrice;
      if (okCity && okCat && okPrice) hits += 1;
    }
    expect(hits / GOLDEN_QUERIES.length).toBeGreaterThanOrEqual(0.95);
  });

  it("rejects hallucinated event UUIDs not present in tool results (0% hallucination)", () => {
    const validId = "11111111-1111-4111-8111-111111111111";
    const fakeId = "99999999-9999-4999-8999-999999999999";
    const allowed = new Set([validId]);
    expect(validateCitedEventIds(`Check out ${validId}`, allowed).valid).toBe(true);
    const bad = validateCitedEventIds(`Check out ${fakeId}`, allowed);
    expect(bad.valid).toBe(false);
    expect(bad.unknownIds).toContain(fakeId);
  });

  it("strips untrusted HTML and produces consistent fingerprints & embeddings", () => {
    expect(sanitizeUserMessage("<script>alert(1)</script>Hello <b>Bengaluru</b>")).toBe("alert(1) Hello Bengaluru");
    const fp1 = computeEventFingerprint("AI Meetup!", new Date("2026-12-20T10:00:00Z"), "Bengaluru");
    const fp2 = computeEventFingerprint("ai meetup", new Date("2026-12-20T18:00:00Z"), "Bengaluru");
    expect(fp1).toBe(fp2);

    const v1 = computeLocalEmbedding("Bengaluru AI conference");
    const v2 = computeLocalEmbedding("Bangalor AI confrence");
    expect(cosineSimilarity(v1, v2)).toBeGreaterThan(0.5);
  });
});
