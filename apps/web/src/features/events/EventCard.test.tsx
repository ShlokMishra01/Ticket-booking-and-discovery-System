// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { EventCard } from "./EventCard.js";
import type { EventSummary } from "../../types/event.js";

const event: EventSummary = {
  id: "event-1",
  code: "TCK-1",
  name: "Night Market",
  description: "A live evening market.",
  category: "festival",
  venueName: "River Hall",
  venueAddress: "1 Riverside Road",
  city: "Pune",
  country: "India",
  timezone: "Asia/Kolkata",
  latitude: 18.52,
  longitude: 73.85,
  startsAt: "2027-01-10T18:30:00.000Z",
  endsAt: "2027-01-10T23:00:00.000Z",
  ticketPrice: "500.00",
  totalSeats: 40,
  availableSeats: 0,
  status: "PUBLISHED",
  imageUrl: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("EventCard", () => {
  it("shows real event details and disables booking when sold out", () => {
    render(
      <MemoryRouter>
        <EventCard event={event} onSelect={vi.fn()} onBook={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Night Market")).toBeInTheDocument();
    expect(screen.getByText(/River Hall/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sold out/i })).toBeDisabled();
  });
});
