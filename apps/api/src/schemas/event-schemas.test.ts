import { describe, expect, it } from "vitest";
import { createEventSchema, eventSearchSchema } from "./event-schemas.js";

const validEvent = {
  code: "TCK-2027-01",
  name: "Night Market",
  description: "Food and music by the river.",
  category: "festival",
  venueName: "River Hall",
  venueAddress: "10 Riverside Road",
  city: "Pune",
  country: "India",
  timezone: "Asia/Kolkata",
  latitude: 18.5204,
  longitude: 73.8567,
  startsAt: "2027-01-10T18:30:00+05:30",
  endsAt: "2027-01-10T23:00:00+05:30",
  ticketPrice: 500,
  totalSeats: 120,
};

describe("createEventSchema", () => {
  it("accepts an event with valid venue coordinates and dates", () => {
    expect(createEventSchema.parse(validEvent)).toMatchObject({
      code: "TCK-2027-01",
      latitude: 18.5204,
      longitude: 73.8567,
      totalSeats: 120,
    });
  });

  it("normalizes event codes and preserves prices to cents", () => {
    const parsed = createEventSchema.parse({ ...validEvent, code: "  tck-2027-01  " });
    expect(parsed.code).toBe("TCK-2027-01");
    expect(parsed.ticketPrice).toBe(500);
  });

  it.each([
    { latitude: 90.01 },
    { longitude: -180.01 },
    { latitude: Number.NaN },
  ])("rejects out-of-range geographic values: %o", (override) => {
    expect(createEventSchema.safeParse({ ...validEvent, ...override }).success).toBe(false);
  });

  it("rejects an end time that is not after the start time", () => {
    expect(
      createEventSchema.safeParse({ ...validEvent, endsAt: validEvent.startsAt }).success,
    ).toBe(false);
  });

  it("rejects a price that cannot be represented in cents", () => {
    expect(createEventSchema.safeParse({ ...validEvent, ticketPrice: 500.555 }).success).toBe(false);
  });

  it("does not accept client-supplied inventory counters", () => {
    expect(createEventSchema.safeParse({ ...validEvent, availableSeats: 1 }).success).toBe(false);
  });
});

describe("eventSearchSchema geographic filters", () => {
  it("parses a radius search with paired coordinates", () => {
    expect(eventSearchSchema.parse({ latitude: "18.52", longitude: "73.85", radiusKm: "20" })).toMatchObject({
      latitude: 18.52,
      longitude: 73.85,
      radiusKm: 20,
      page: 1,
      limit: 24,
    });
  });

  it("rejects partial or reversed map bounds", () => {
    expect(eventSearchSchema.safeParse({ west: "10", south: "5", north: "20" }).success).toBe(false);
    expect(eventSearchSchema.safeParse({ west: "10", east: "20", south: "30", north: "20" }).success).toBe(false);
  });

  it("requires coordinates together and bounds a radius to 500 km", () => {
    expect(eventSearchSchema.safeParse({ latitude: "20" }).success).toBe(false);
    expect(eventSearchSchema.safeParse({ latitude: "20", longitude: "20", radiusKm: "501" }).success).toBe(false);
  });
});
