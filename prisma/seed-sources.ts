import { EventSourceKind } from "@prisma/client";
import { prisma } from "../apps/api/src/db/prisma.js";
import { syncAllEnabledSources } from "../apps/api/src/services/event-ingestion-service.js";

const PUBLIC_INDIAN_SOURCES = [
  {
    name: "Bangalore International Centre (BIC)",
    slug: "bic-bengaluru-api",
    kind: EventSourceKind.API_JSON,
    url: "https://bangaloreinternationalcentre.org/wp-json/tribe/events/v1/events",
    defaultCity: "Bengaluru",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: 12.9698,
    defaultLongitude: 77.6499,
  },
  {
    name: "Meetup Public Events — Mumbai",
    slug: "meetup-mumbai",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Mumbai&source=EVENTS",
    defaultCity: "Mumbai",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Delhi",
    slug: "meetup-delhi",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Delhi&source=EVENTS",
    defaultCity: "Delhi",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Bengaluru",
    slug: "meetup-bengaluru",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Bengaluru&source=EVENTS",
    defaultCity: "Bengaluru",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Hyderabad",
    slug: "meetup-hyderabad",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Hyderabad&source=EVENTS",
    defaultCity: "Hyderabad",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Pune",
    slug: "meetup-pune",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Pune&source=EVENTS",
    defaultCity: "Pune",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Chennai",
    slug: "meetup-chennai",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Chennai&source=EVENTS",
    defaultCity: "Chennai",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Kolkata",
    slug: "meetup-kolkata",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Kolkata&source=EVENTS",
    defaultCity: "Kolkata",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Serendipity Arts Festival — Goa",
    slug: "serendipity-arts-goa",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.serendipityartsfestival.com/",
    defaultCity: "Goa",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Jaipur",
    slug: "meetup-jaipur",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Jaipur&source=EVENTS",
    defaultCity: "Jaipur",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Ahmedabad",
    slug: "meetup-ahmedabad",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Ahmedabad&source=EVENTS",
    defaultCity: "Ahmedabad",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Kochi",
    slug: "meetup-kochi",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Kochi&source=EVENTS",
    defaultCity: "Kochi",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Chandigarh",
    slug: "meetup-chandigarh",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Chandigarh&source=EVENTS",
    defaultCity: "Chandigarh",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Goa",
    slug: "meetup-goa",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Goa&source=EVENTS",
    defaultCity: "Goa",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Lucknow",
    slug: "meetup-lucknow",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Lucknow&source=EVENTS",
    defaultCity: "Lucknow",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
  {
    name: "Meetup Public Events — Indore",
    slug: "meetup-indore",
    kind: EventSourceKind.HTML_JSONLD,
    url: "https://www.meetup.com/find/?location=in--Indore&source=EVENTS",
    defaultCity: "Indore",
    defaultCountry: "India",
    defaultTimezone: "Asia/Kolkata",
    defaultLatitude: null,
    defaultLongitude: null,
  },
];

async function main() {
  for (const src of PUBLIC_INDIAN_SOURCES) {
    await prisma.eventSource.upsert({
      where: { slug: src.slug },
      create: src,
      update: {
        name: src.name,
        kind: src.kind,
        url: src.url,
        defaultCity: src.defaultCity,
        defaultCountry: src.defaultCountry,
        defaultTimezone: src.defaultTimezone,
        defaultLatitude: src.defaultLatitude,
        defaultLongitude: src.defaultLongitude,
      },
    });
  }

  console.info(`Registered/updated ${PUBLIC_INDIAN_SOURCES.length} public Indian event sources.`);
  const results = await syncAllEnabledSources();
  console.table(results);

  const totalExternal = await prisma.event.count({ where: { sourceType: "EXTERNAL" } });
  const upcomingExternal = await prisma.event.count({ where: { sourceType: "EXTERNAL", startsAt: { gt: new Date() }, status: "PUBLISHED" } });
  const totalDemo = await prisma.event.count({ where: { isDemo: true } });
  console.info(`Database totals -> External: ${totalExternal} (Upcoming: ${upcomingExternal}), Demo: ${totalDemo}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
