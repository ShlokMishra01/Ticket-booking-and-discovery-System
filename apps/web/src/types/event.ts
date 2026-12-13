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
  organizerName?: string;
  cancellationPolicy?: string;
  ticketTiers?: Array<{ id: string; name: string; price: string; totalSeats: number; availableSeats: number }>;
};

export type EventPage = {
  data: EventSummary[];
  pagination: { page: number; limit: number; total: number };
};
