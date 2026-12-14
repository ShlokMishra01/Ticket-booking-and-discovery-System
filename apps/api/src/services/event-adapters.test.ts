import { afterEach, describe, expect, it, vi } from "vitest";
import { computeEventFingerprint, fetchTicketmasterIndiaEvents, fetchWikidataIndianFestivals } from "./event-adapters.js";

describe("event-adapters", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("skips Ticketmaster gracefully when TICKETMASTER_API_KEY is unset", async () => {
    const events = await fetchTicketmasterIndiaEvents("Mumbai");
    expect(Array.isArray(events)).toBe(true);
  });

  it("parses upcoming Wikidata Indian festivals from SPARQL response", async () => {
    const futureIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: {
            bindings: [
              {
                item: { value: "http://www.wikidata.org/entity/Q12345" },
                itemLabel: { value: "Hornbill Festival" },
                date: { value: futureIso },
                lat: { value: "25.6751" },
                lon: { value: "94.1086" },
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );

    const festivals = await fetchWikidataIndianFestivals();
    expect(festivals).toHaveLength(1);
    expect(festivals[0]?.name).toBe("Hornbill Festival");
    expect(festivals[0]?.hasVerifiedCoordinates).toBe(true);
    expect(festivals[0]?.priceKnown).toBe(false);
  });

  it("produces stable deduplication fingerprints across sources", () => {
    const d = new Date("2026-12-25T18:00:00Z");
    expect(computeEventFingerprint("Sunburn Arena", d, "Mumbai")).toBe(
      computeEventFingerprint("sunburn arena!", d, "mumbai"),
    );
  });
});
