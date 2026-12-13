import { EventSourceType, EventStatus, EventVerificationStatus, Prisma, PrismaClient } from "@prisma/client";
import { inferLayoutForCategory } from "../apps/api/src/services/seat-layout.js";

const prisma = new PrismaClient();

const destinations = [
  { city: "Mumbai", state: "Maharashtra", lat: 19.076, lon: 72.878, tz: "Asia/Kolkata" },
  { city: "Pune", state: "Maharashtra", lat: 18.520, lon: 73.856, tz: "Asia/Kolkata" },
  { city: "Nagpur", state: "Maharashtra", lat: 21.146, lon: 79.088, tz: "Asia/Kolkata" },
  { city: "Delhi", state: "Delhi", lat: 28.614, lon: 77.209, tz: "Asia/Kolkata" },
  { city: "Bengaluru", state: "Karnataka", lat: 12.972, lon: 77.595, tz: "Asia/Kolkata" },
  { city: "Hyderabad", state: "Telangana", lat: 17.385, lon: 78.487, tz: "Asia/Kolkata" },
  { city: "Chennai", state: "Tamil Nadu", lat: 13.083, lon: 80.270, tz: "Asia/Kolkata" },
  { city: "Kolkata", state: "West Bengal", lat: 22.573, lon: 88.364, tz: "Asia/Kolkata" },
  { city: "Ahmedabad", state: "Gujarat", lat: 23.022, lon: 72.571, tz: "Asia/Kolkata" },
  { city: "Jaipur", state: "Rajasthan", lat: 26.913, lon: 75.787, tz: "Asia/Kolkata" },
  { city: "Goa", state: "Goa", lat: 15.490, lon: 73.827, tz: "Asia/Kolkata" },
  { city: "Varanasi", state: "Uttar Pradesh", lat: 25.318, lon: 83.010, tz: "Asia/Kolkata" },
];

const ideas = [
  { category: "comedy", title: "The Almost Famous Laugh Tour", description: "A fictional line-up of sharp new voices, crowd work and big-city stories in an intimate evening of stand-up." },
  { category: "concert", title: "Indie Afterglow: Live Sessions", description: "A fictional live music showcase bringing together independent singers, a house band and fresh acoustic arrangements." },
  { category: "festival", title: "Monsoon Colour Fields", description: "A fictional open-air celebration with local makers, installations, food stalls and a sunset music programme." },
  { category: "spiritual", title: "Evening of Bhakti and Reflection", description: "A fictional community gathering for devotional music, quiet reflection and a shared cultural programme." },
  { category: "theatre", title: "The Last Local: A Stage Story", description: "A fictional contemporary play about chance encounters, changing neighbourhoods and the ride home." },
  { category: "cultural", title: "Many Voices of India", description: "A fictional evening of regional dance, short performances and stories presented by emerging local artists." },
  { category: "conference", title: "Build for Tomorrow Summit", description: "A fictional day of practical technology talks, product demos and thoughtful conversations for builders." },
  { category: "business", title: "Founders' Table: Ideas in Motion", description: "A fictional small-group meetup for entrepreneurs to exchange lessons, meet collaborators and test new ideas." },
  { category: "workshop", title: "Make Your First Podcast", description: "A fictional hands-on workshop covering story structure, recording basics and a simple edit-to-publish workflow." },
  { category: "sports", title: "City Lights 5K Run", description: "A fictional community run with a relaxed pace, warm-up leaders and a finish-line gathering for participants." },
  { category: "food", title: "The Great Street Food Social", description: "A fictional tasting walk celebrating regional favourites, new home cooks and lively food stories." },
  { category: "family", title: "Little Inventors Play Day", description: "A fictional family afternoon of hands-on building, playful science stations and creative challenges." },
  { category: "exhibition", title: "Small Worlds: Art and Objects", description: "A fictional pop-up exhibition of illustration, printmaking and objects by emerging independent artists." },
  { category: "music festival", title: "Sunset Frequencies", description: "A fictional multi-artist music gathering with an easy-going afternoon set and a long sunset finale." },
  { category: "nightlife", title: "After Hours: The Listening Room", description: "A fictional late-night listening party with guest selectors and a carefully curated dance-floor set." },
  { category: "education", title: "Sketch, Draw, Repeat", description: "A fictional beginner-friendly drawing session with guided exercises, shared materials and room to experiment." },
  { category: "wellness", title: "Slow Sunday: Movement and Breath", description: "A fictional guided movement and breathing session for anyone looking to reset and reconnect." },
  { category: "film", title: "Shorts Under the Stars", description: "A fictional outdoor screening of independent short films followed by a relaxed audience conversation." },
];

const venues = ["Demo Riverside Lawn", "Demo Arts Courtyard", "Demo Culture Hall", "Demo Open-Air Pavilion", "Demo Community Studio", "Demo Convention Space"];
const ticketPlans = [
  [{ name: "Early entry", price: 499, seats: 80 }, { name: "Standard", price: 799, seats: 180 }, { name: "Front row", price: 1299, seats: 40 }],
  [{ name: "Workshop pass", price: 0, seats: 60 }, { name: "Supporter pass", price: 349, seats: 100 }],
  [{ name: "General admission", price: 599, seats: 250 }, { name: "Reserved", price: 999, seats: 50 }],
];

async function main() {
  if (process.argv.includes("--remove")) {
    const owned = await prisma.event.findMany({ where: { demoKey: { startsWith: "tickora-demo-v1-" }, isDemo: true }, select: { id: true } });
    let removed = 0;
    let preserved = 0;
    for (const event of owned) {
      const bookings = await prisma.booking.count({ where: { eventId: event.id } });
      if (bookings) {
        await prisma.event.update({ where: { id: event.id }, data: { status: EventStatus.CANCELLED } });
        preserved += 1;
      } else {
        await prisma.event.delete({ where: { id: event.id } });
        removed += 1;
      }
    }
    console.info(`Demo removal complete: ${removed} unbooked demo events removed; ${preserved} booked demo events cancelled and preserved.`);
    return;
  }

  const base = nextSaturday(new Date());
  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (let index = 0; index < 36; index += 1) {
    const destination = destinations[index % destinations.length]!;
    const idea = ideas[index % ideas.length]!;
    const key = `tickora-demo-v1-${String(index + 1).padStart(2, "0")}`;
    const code = `DEMO-${destination.city.slice(0, 3).toUpperCase()}-${String(index + 1).padStart(3, "0")}`;
    const day = new Date(base);
    day.setDate(day.getDate() + Math.floor(index / destinations.length) * 7);
    const startsAt = new Date(day);
    startsAt.setUTCHours(10 + (index % 7) * 1, index % 2 ? 30 : 0, 0, 0);
    const endsAt = new Date(startsAt.getTime() + (idea.category === "conference" ? 8 : 3) * 60 * 60 * 1000);
    const tiers = ticketPlans[index % ticketPlans.length]!;
    const totalSeats = tiers.reduce((sum, tier) => sum + tier.seats, 0);
    const venueIndex = index % venues.length;
    const data = {
      code,
      name: `DEMO · ${destination.city}: ${idea.title}`,
      description: `${idea.description}\n\nThis is a fictional TICKORA demonstration event. It is not a real public listing. The programme, venue and organizer are invented for product demonstration only.`,
      category: idea.category,
      venueName: `${destination.city} ${venues[venueIndex]}`,
      venueAddress: `Demo District ${venueIndex + 1}, ${destination.city}, ${destination.state}, India`,
      city: destination.city,
      country: "India",
      timezone: destination.tz,
      latitude: Number((destination.lat + ((index % 3) - 1) * 0.018).toFixed(6)),
      longitude: Number((destination.lon + ((index % 4) - 1.5) * 0.022).toFixed(6)),
      startsAt,
      endsAt,
      ticketPrice: new Prisma.Decimal(Math.min(...tiers.map((tier) => tier.price))),
      totalSeats,
      status: EventStatus.PUBLISHED,
      imageUrl: null,
      organizerName: "TICKORA Demo Organizers",
      cancellationPolicy: "Demo event. Cancellations are simulated; no real payment is collected.",
      isDemo: true,
      sourceType: EventSourceType.DEMO,
      verificationStatus: EventVerificationStatus.DEMO,
      venueLayoutType: inferLayoutForCategory(idea.category, index),
    };

    let event = await prisma.event.findUnique({ where: { demoKey: key } });
    if (!event) {
      const codeOwner = await prisma.event.findUnique({ where: { code } });
      if (codeOwner) {
        skipped += 1;
        console.warn(`Skipped ${code}: that code belongs to a non-seeder event.`);
        continue;
      }
      event = await prisma.event.create({ data: { ...data, demoKey: key, availableSeats: totalSeats } });
      created += 1;
    } else {
      const sold = event.totalSeats - event.availableSeats;
      event = await prisma.event.update({
        where: { id: event.id },
        data: { ...data, availableSeats: Math.max(0, totalSeats - sold) },
      });
      updated += 1;
    }

    for (const tier of tiers) {
      const existing = await prisma.ticketTier.findUnique({ where: { eventId_name: { eventId: event.id, name: tier.name } } });
      const sold = existing ? existing.totalSeats - existing.availableSeats : 0;
      await prisma.ticketTier.upsert({
        where: { eventId_name: { eventId: event.id, name: tier.name } },
        update: { price: tier.price, totalSeats: tier.seats, availableSeats: Math.max(0, tier.seats - sold) },
        create: { eventId: event.id, name: tier.name, price: tier.price, totalSeats: tier.seats, availableSeats: tier.seats },
      });
    }
  }

  console.info(`Demo seed complete: ${created} created, ${updated} updated, ${skipped} safely skipped.`);
}

function nextSaturday(now: Date) {
  const saturday = new Date(now);
  const offset = (6 - saturday.getDay() + 7) % 7 || 7;
  saturday.setDate(saturday.getDate() + offset);
  saturday.setHours(0, 0, 0, 0);
  return saturday;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
