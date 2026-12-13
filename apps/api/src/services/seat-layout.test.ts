import { Prisma, VenueLayoutType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { generateVenueSeats, inferLayoutForCategory } from "./seat-layout.js";

describe("seat-layout generator", () => {
  const basePrice = new Prisma.Decimal(500);
  const tiers = [
    { id: "t1", name: "VIP", price: new Prisma.Decimal(1200), totalSeats: 40 },
    { id: "t2", name: "Standard", price: new Prisma.Decimal(700), totalSeats: 100 },
  ];

  it("generates seats for Cinema, Stadium, Concert, Theatre, and Auditorium", () => {
    for (const layout of [
      VenueLayoutType.CINEMA,
      VenueLayoutType.STADIUM,
      VenueLayoutType.CONCERT,
      VenueLayoutType.THEATRE,
      VenueLayoutType.AUDITORIUM,
    ]) {
      const seats = generateVenueSeats(layout, basePrice, tiers);
      expect(seats.length).toBeGreaterThan(20);
      expect(new Set(seats.map((s) => `${s.section}:${s.rowLabel}:${s.seatNumber}`)).size).toBe(seats.length);
    }
  });

  it("returns no fixed seats for GENERAL_ADMISSION", () => {
    expect(generateVenueSeats(VenueLayoutType.GENERAL_ADMISSION, basePrice, tiers)).toHaveLength(0);
  });

  it("infers venue layout types from categories", () => {
    expect(inferLayoutForCategory("film", 0)).toBe(VenueLayoutType.CINEMA);
    expect(inferLayoutForCategory("sports", 0)).toBe(VenueLayoutType.STADIUM);
    expect(inferLayoutForCategory("concert", 0)).toBe(VenueLayoutType.CONCERT);
    expect(inferLayoutForCategory("theatre", 0)).toBe(VenueLayoutType.THEATRE);
    expect(inferLayoutForCategory("conference", 0)).toBe(VenueLayoutType.AUDITORIUM);
  });
});
