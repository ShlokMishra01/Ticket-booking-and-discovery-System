import { describe, expect, it } from "vitest";
import { parseNaturalLanguageQuery } from "./smart-discovery-service.js";

describe("smart-discovery-service natural language parser", () => {
  it("extracts city, categories, budget, date, and group size from natural language", () => {
    const ctx = parseNaturalLanguageQuery("music concert in Bangalore this weekend under ₹1500 for 2 tickets");
    expect(ctx.city).toBe("Bengaluru");
    expect(ctx.categories).toContain("concert");
    expect(ctx.dateLabel).toBe("this weekend");
    expect(ctx.maxPrice).toBe(1500);
    expect(ctx.groupSize).toBe(2);
  });

  it("refines conversational context without losing prior filters", () => {
    const first = parseNaturalLanguageQuery("tech meetup in Bengaluru");
    const refined = parseNaturalLanguageQuery("make it under 500 in Mumbai", first);
    expect(refined.city).toBe("Mumbai");
    expect(refined.categories).toContain("conference");
    expect(refined.maxPrice).toBe(500);
  });

  it("resets context on reset command", () => {
    const first = parseNaturalLanguageQuery("comedy in Pune");
    expect(parseNaturalLanguageQuery("reset", first)).toEqual({});
  });
});
