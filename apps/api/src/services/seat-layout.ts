import { Prisma, VenueLayoutType } from "@prisma/client";

export type GeneratedSeatSpec = {
  section: string;
  rowLabel: string;
  seatNumber: string;
  label: string;
  x: number;
  y: number;
  price: Prisma.Decimal;
  ticketTierId?: string;
};

type TierInput = { id: string; name: string; price: Prisma.Decimal; totalSeats: number };

const ROW_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Generates deterministic, realistic 2D seat coordinates and section assignments
 * for supported venue layouts so demo-managed events have real backend seat inventory.
 */
export function generateVenueSeats(
  layoutType: VenueLayoutType,
  basePrice: Prisma.Decimal,
  tiers: TierInput[],
): GeneratedSeatSpec[] {
  if (layoutType === VenueLayoutType.GENERAL_ADMISSION) {
    return [];
  }

  const sortedTiers = [...tiers].sort((a, b) => Number(b.price) - Number(a.price));
  const tierForIndex = (idx: number): { price: Prisma.Decimal; ticketTierId?: string } => {
    if (sortedTiers.length === 0) return { price: basePrice };
    const tier = sortedTiers[Math.min(idx, sortedTiers.length - 1)]!;
    return { price: tier.price, ticketTierId: tier.id };
  };

  const seats: GeneratedSeatSpec[] = [];

  if (layoutType === VenueLayoutType.CINEMA) {
    // 6 rows x 10 seats with a center aisle
    const rows = 6;
    const cols = 10;
    for (let r = 0; r < rows; r += 1) {
      const rowLabel = ROW_LETTERS[r]!;
      const section = r < 2 ? "Front" : r < 4 ? "Classic" : "Recliner";
      const tier = tierForIndex(r >= 4 ? 0 : r >= 2 ? 1 : 2);
      for (let c = 0; c < cols; c += 1) {
        const aisleOffset = c >= 5 ? 24 : 0;
        seats.push({
          section,
          rowLabel,
          seatNumber: String(c + 1),
          label: `${rowLabel}-${c + 1}`,
          x: 80 + c * 38 + aisleOffset,
          y: 120 + r * 42,
          price: tier.price,
          ticketTierId: tier.ticketTierId,
        });
      }
    }
    return seats;
  }

  if (layoutType === VenueLayoutType.STADIUM) {
    // 4 stands around a central pitch
    const stands = [
      { section: "North Stand", ox: 140, oy: 40, rows: 3, cols: 8, tierIdx: 1 },
      { section: "South Stand", ox: 140, oy: 310, rows: 3, cols: 8, tierIdx: 0 },
      { section: "East Stand", ox: 440, oy: 120, rows: 4, cols: 3, tierIdx: 2 },
      { section: "West Stand", ox: 40, oy: 120, rows: 4, cols: 3, tierIdx: 2 },
    ];
    for (const stand of stands) {
      const tier = tierForIndex(stand.tierIdx);
      for (let r = 0; r < stand.rows; r += 1) {
        const rowLabel = ROW_LETTERS[r]!;
        for (let c = 0; c < stand.cols; c += 1) {
          seats.push({
            section: stand.section,
            rowLabel,
            seatNumber: String(c + 1),
            label: `${stand.section.split(" ")[0]}-${rowLabel}${c + 1}`,
            x: stand.ox + c * 32,
            y: stand.oy + r * 32,
            price: tier.price,
            ticketTierId: tier.ticketTierId,
          });
        }
      }
    }
    return seats;
  }

  if (layoutType === VenueLayoutType.THEATRE) {
    // Orchestra (4x10) + Balcony (2x10)
    for (let r = 0; r < 4; r += 1) {
      const rowLabel = ROW_LETTERS[r]!;
      const tier = tierForIndex(r < 2 ? 0 : 1);
      for (let c = 0; c < 10; c += 1) {
        const aisle = c >= 5 ? 20 : 0;
        seats.push({
          section: "Orchestra",
          rowLabel,
          seatNumber: String(c + 1),
          label: `ORC-${rowLabel}${c + 1}`,
          x: 80 + c * 36 + aisle,
          y: 110 + r * 38,
          price: tier.price,
          ticketTierId: tier.ticketTierId,
        });
      }
    }
    for (let r = 0; r < 2; r += 1) {
      const rowLabel = ROW_LETTERS[r + 4]!;
      const tier = tierForIndex(2);
      for (let c = 0; c < 10; c += 1) {
        const aisle = c >= 5 ? 20 : 0;
        seats.push({
          section: "Balcony",
          rowLabel,
          seatNumber: String(c + 1),
          label: `BAL-${rowLabel}${c + 1}`,
          x: 80 + c * 36 + aisle,
          y: 290 + r * 38,
          price: tier.price,
          ticketTierId: tier.ticketTierId,
        });
      }
    }
    return seats;
  }

  if (layoutType === VenueLayoutType.AUDITORIUM) {
    // Fan-like rows widening from front to back
    const rowCounts = [6, 8, 10, 12, 12];
    rowCounts.forEach((count, r) => {
      const rowLabel = ROW_LETTERS[r]!;
      const section = r < 2 ? "VIP Front" : "Main Hall";
      const tier = tierForIndex(r < 2 ? 0 : 1);
      const startX = 280 - ((count - 1) * 34) / 2;
      for (let c = 0; c < count; c += 1) {
        const curveY = Math.abs(c - (count - 1) / 2) * 3;
        seats.push({
          section,
          rowLabel,
          seatNumber: String(c + 1),
          label: `${rowLabel}-${c + 1}`,
          x: startX + c * 34,
          y: 115 + r * 42 + curveY,
          price: tier.price,
          ticketTierId: tier.ticketTierId,
        });
      }
    });
    return seats;
  }

  // CONCERT: VIP Pit + Main Floor + Upper Tier
  const blocks = [
    { section: "Front Pit", rows: 2, cols: 8, oy: 105, tierIdx: 0 },
    { section: "Main Floor", rows: 3, cols: 10, oy: 195, tierIdx: 1 },
    { section: "Upper Tier", rows: 2, cols: 10, oy: 325, tierIdx: 2 },
  ];
  for (const block of blocks) {
    const tier = tierForIndex(block.tierIdx);
    const startX = 280 - ((block.cols - 1) * 36) / 2;
    for (let r = 0; r < block.rows; r += 1) {
      const rowLabel = ROW_LETTERS[r]!;
      for (let c = 0; c < block.cols; c += 1) {
        seats.push({
          section: block.section,
          rowLabel,
          seatNumber: String(c + 1),
          label: `${block.section.split(" ")[0]!.toUpperCase()}-${rowLabel}${c + 1}`,
          x: startX + c * 36,
          y: block.oy + r * 36,
          price: tier.price,
          ticketTierId: tier.ticketTierId,
        });
      }
    }
  }
  return seats;
}

export function inferLayoutForCategory(category: string, index: number): VenueLayoutType {
  const lower = category.toLowerCase();
  if (lower.includes("film")) return VenueLayoutType.CINEMA;
  if (lower.includes("sports")) return VenueLayoutType.STADIUM;
  if (lower.includes("theatre") || lower.includes("comedy") || lower.includes("cultural")) {
    return index % 2 === 0 ? VenueLayoutType.THEATRE : VenueLayoutType.AUDITORIUM;
  }
  if (lower.includes("concert") || lower.includes("festival") || lower.includes("nightlife")) {
    return VenueLayoutType.CONCERT;
  }
  if (lower.includes("conference") || lower.includes("education")) {
    return VenueLayoutType.AUDITORIUM;
  }
  return VenueLayoutType.GENERAL_ADMISSION;
}
