export type VenueLayoutType =
  | "GENERAL_ADMISSION"
  | "CINEMA"
  | "STADIUM"
  | "CONCERT"
  | "THEATRE"
  | "AUDITORIUM";

export type EventSourceType = "INTERNAL" | "DEMO" | "EXTERNAL";
export type EventVerificationStatus = "VERIFIED" | "UNVERIFIED" | "DEMO";

export type EventSummary = {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  venueName: string;
  venueAddress: string;
  city: string;
  country: string;
  timezone: string;
  latitude: number;
  longitude: number;
  startsAt: string;
  endsAt: string;
  ticketPrice: string;
  totalSeats: number;
  availableSeats: number;
  status: "PUBLISHED" | "CANCELLED";
  imageUrl: string | null;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
  sourceType?: EventSourceType;
  externalUrl?: string | null;
  ticketUrl?: string | null;
  locality?: string | null;
  priceMax?: string | null;
  isPriceEstimated?: boolean;
  ticketOptions?: Array<{ name: string; price: number | null; currency: string }> | null;
  seatingPreviewLayout?: VenueLayoutType | null;
  verificationStatus?: EventVerificationStatus;
  venueLayoutType?: VenueLayoutType;
  priceKnown?: boolean;
  hasVerifiedCoordinates?: boolean;
  lastSeenAt?: string | null;
  lastVerifiedAt?: string | null;
  source?: { name: string; url: string; lastSyncedAt: string | null } | null;
  matchReasons?: string[];
  organizerName?: string;
  cancellationPolicy?: string;
  ticketTiers?: Array<{ id: string; name: string; price: string; totalSeats: number; availableSeats: number }>;
};

export type EventPage = {
  data: EventSummary[];
  pagination: { page: number; limit: number; total: number };
};

export type SeatItem = {
  id: string;
  section: string;
  rowLabel: string;
  seatNumber: string;
  label: string;
  x: number;
  y: number;
  price: string;
  ticketTierId: string | null;
  status: "AVAILABLE" | "HELD" | "BOOKED" | "BLOCKED" | "MY_HOLD";
  holdId: string | null;
  holdExpiresAt: string | null;
};

export type SeatMapResponse = {
  eventId: string;
  sourceType: EventSourceType;
  externalUrl: string | null;
  ticketUrl?: string | null;
  layoutType: VenueLayoutType;
  isPreviewOnly?: boolean;
  seats: SeatItem[];
  myHolds: Array<{ id: string; seatId: string; expiresAt: string }>;
};

export type EventSourceItem = {
  id: string;
  name: string;
  slug: string;
  kind: "ICS" | "RSS" | "HTML_JSONLD" | "API_JSON" | "TICKETMASTER" | "EVENTBRITE" | "WIKIDATA";
  url: string;
  defaultCity: string | null;
  defaultCountry: string | null;
  enabled: boolean;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
  lastSyncCount: number;
  consecutiveFailures?: number;
  _count?: { events: number };
};

export type AdminAnalytics = {
  events: { total: number; demo: number; external: number };
  bookings: { confirmed: number; revenue: string };
  tickets: { active: number; checkedIn: number };
  inventory: { activeHolds: number; waitlistCount: number };
  sources: { enabled: number };
};
