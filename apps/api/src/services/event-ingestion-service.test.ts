import { EventSourceKind } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  assertSafeSourceUrl,
  parseApiJsonEvents,
  parseIcsEvents,
  parseJsonLdEvents,
  parseRssEvents,
} from "./event-ingestion-service.js";

const mockSource = {
  id: "00000000-0000-0000-0000-000000000001",
  name: "Public City Calendar",
  slug: "city-cal",
  kind: EventSourceKind.HTML_JSONLD,
  url: "https://events.example.org/calendar",
  defaultCity: "Bengaluru",
  defaultCountry: "India",
  defaultTimezone: "Asia/Kolkata",
  defaultLatitude: 12.9716,
  defaultLongitude: 77.5946,
};

describe("event-ingestion-service parsers & SSRF guard", () => {
  it("blocks private and loopback URLs", () => {
    expect(() => assertSafeSourceUrl("http://127.0.0.1:4000/events")).toThrow();
    expect(() => assertSafeSourceUrl("http://localhost:8080/feed.ics")).toThrow();
    expect(() => assertSafeSourceUrl("http://192.168.1.10/rss")).toThrow();
    expect(() => assertSafeSourceUrl("ftp://example.org/events")).toThrow();
    expect(assertSafeSourceUrl("https://events.example.org/feed.ics").hostname).toBe("events.example.org");
  });

  it("extracts schema.org Event JSON-LD from HTML", () => {
    const html = `
      <html><head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Event",
            "name": "Bengaluru Jazz Evening",
            "startDate": "2027-05-10T19:00:00+05:30",
            "url": "https://events.example.org/jazz",
            "location": {
              "@type": "Place",
              "name": "Indiranagar Amphitheatre",
              "address": { "addressLocality": "Bengaluru", "addressCountry": "India" }
            },
            "offers": { "price": "450" }
          }
        </script>
      </head></html>
    `;
    const events = parseJsonLdEvents(html, mockSource);
    expect(events).toHaveLength(1);
    expect(events[0]?.name).toBe("Bengaluru Jazz Evening");
    expect(events[0]?.venueName).toBe("Indiranagar Amphitheatre");
    expect(events[0]?.ticketPrice).toBe(450);
    expect(events[0]?.externalUrl).toBe("https://events.example.org/jazz");
  });

  it("parses RFC 5545 iCalendar VEVENT entries", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:evt-123@example.org",
      "SUMMARY:Open Source Meetup",
      "DTSTART:20270601T140000Z",
      "DTEND:20270601T160000Z",
      "LOCATION:Tech Hub Hall",
      "URL:https://events.example.org/oss",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const events = parseIcsEvents(ics, mockSource);
    expect(events).toHaveLength(1);
    expect(events[0]?.externalId).toBe("evt-123@example.org");
    expect(events[0]?.venueName).toBe("Tech Hub Hall");
  });

  it("parses RSS feed items", () => {
    const rss = `
      <rss><channel>
        <item>
          <guid>rss-1</guid>
          <title>Design Systems Talk</title>
          <link>https://events.example.org/design</link>
          <pubDate>Tue, 15 Jun 2027 18:00:00 +0530</pubDate>
          <description>Community talk on UI systems.</description>
        </item>
      </channel></rss>
    `;
    const events = parseRssEvents(rss, mockSource);
    expect(events).toHaveLength(1);
    expect(events[0]?.name).toBe("Design Systems Talk");
  });

  it("normalizes JSON API event arrays", () => {
    const payload = {
      events: [
        {
          id: "api-99",
          title: "Civic Hackathon",
          startDate: "2027-07-20T09:00:00+05:30",
          venue: "Civic Center",
          city: "Pune",
          url: "https://events.example.org/hack",
        },
      ],
    };
    const events = parseApiJsonEvents(payload, mockSource);
    expect(events).toHaveLength(1);
    expect(events[0]?.city).toBe("Pune");
    expect(events[0]?.externalId).toBe("api-99");
  });
});
