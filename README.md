<div align="center">
  <img src="docs/tickora-banner.svg" alt="TICKORA — discover events, explore the map, book tickets" width="100%">
</div>

<div align="center">

**Find your next live experience.**

[Features](#project-summary) · [Technology](#technology-stack) · [Run locally](#local-development) · [Architecture](#architecture) · [API](#api-overview)

</div>

# TICKORA

TICKORA is a full-stack Indian event discovery, geospatial exploration, and demo ticketing platform built as a TypeScript monorepo. The repository contains a React web app, an Express API, and a PostgreSQL/Prisma data layer.

> [!IMPORTANT]
> **TICKORA does not process real payments.** Demo UPI and Demo Card are simulated outcomes only; no real card numbers, CVVs, UPI PINs, or banking credentials are collected. External events link to their official event or ticket pages and do not receive TICKORA-issued QR tickets or fabricated seat inventory.

## Project summary

TICKORA brings together two clearly distinguished kinds of events:

- **External events** are discovered from configured public sources, normalized into a common format, fingerprinted to reduce cross-source duplicates, geocoded where possible, and shown with source attribution and official event or booking links. Prices and venue details are shown as reported by a source; unknown values are identified as unknown. An external event's seat layout, when present, is a preview only—TICKORA does not hold or sell those seats.
- **TICKORA-managed events** are administered in TICKORA. Clearly labeled **DEMO** events can use interactive seat maps, transactional 10-minute seat holds, FIFO waitlists, simulated checkout, and individual QR ticket issuance. Admins can verify and check in issued demo tickets.

External source coverage depends on the configured feed, its availability, its published data, and any required provider credentials. The app does not imply that a source is exhaustive or real-time.

## Features

- Discover events in a map or list, with city, category, price, date, and source filters.
- Explore event locations with zoom-aware map clusters, event markers, map-theme toggle, area search, and synchronized map/list selection.
- Find events with natural-language discovery and an optional conversational TICKORA Guide.
- Inspect event details, organizer and source attribution, official ticket links, price status, weather, and calendar feeds.
- View an interactive seating layout for managed events; hold up to 10 seats for 10 minutes and release them at any time.
- Join a waitlist for an eligible sold-out managed event. As inventory becomes available, waiting entries are considered oldest-first and eligible entries receive a time-limited offer.
- Test Demo UPI or Demo Card success, failure, and cancellation outcomes on eligible demo listings. Only successful demo checkouts reserve inventory and issue tickets.
- View, print, and cancel eligible bookings and individual QR tickets.
- Check in attendees from Admin Studio by scanning a QR code or entering its token; check-ins are audited and repeat scans are rejected.
- Submit community events for moderation, save events, review organizer analytics, and manage discovery sources from Admin Studio.
- Resize and cache event poster images through the API, with generated poster artwork as a fallback.

## Technology stack

Versions below follow the project manifests and lockfile.

| Area | Main dependencies |
| --- | --- |
| Frontend | React 19.3.1, TypeScript 5.8.3, Vite 7.3.8, Tailwind CSS 3.4.17, React Router 7.18.7, TanStack Query 5.108.7, Framer Motion 15.0.2, React Hook Form 7.93.0, Lucide React 1.91.0 |
| Maps and media | MapLibre GL 6.22.0, OpenFreeMap vector styles, OpenStreetMap raster fallback, Sharp 0.35.6, BlurHash 2.0.5 |
| Backend | Node.js, Express 5.1.0, TypeScript, Zod 4.6.7, Helmet 8.1.0, CORS 2.8.5, express-rate-limit 8.0.1, Pino 10.4.0, LRU Cache 11.6.0, Cheerio 1.2.0 |
| Database and authentication | PostgreSQL 16+, Prisma ORM 6.12.0, JWT (`jsonwebtoken` 9.0.2) in HTTP-only cookies, bcrypt 6.0.0 |
| Discovery and AI | Configurable public event adapters, geocoding, hybrid event search, embeddings, and a multi-provider LLM router |
| QR tickets | `qrcode` 1.5.4 for QR generation and `@zxing/browser` 0.2.1 for camera scanning |
| Testing | Vitest 4.1.12, React Testing Library 16.3.3, Supertest 7.1.4, Playwright 1.66.0, and PostgreSQL-backed integration tests |

Optional LLM and external discovery credentials are configured with environment variables; the app can run without optional LLM API keys. See [`.env.example`](.env.example).

## Data model

The Prisma schema is in [`prisma/schema.prisma`](prisma/schema.prisma), with migrations in [`prisma/migrations/`](prisma/migrations/).

**Enums:** `Role`, `EventStatus`, `BookingStatus`, `DemoPaymentStatus`, `DemoPaymentMethod`, `TicketStatus`, `EventSourceType`, `EventSourceKind`, `EventVerificationStatus`, `VenueLayoutType`, `SeatInventoryStatus`, `SeatHoldStatus`, and `WaitlistStatus`.

| Domain | Models |
| --- | --- |
| Accounts and authentication | `User` |
| Events and discovery | `Event`, `TicketTier`, `EventSource`, `EventEmbedding`, `GeocodeCache`, `SavedEvent`, `SubmittedEvent` |
| Ticketing and inventory | `Seat`, `SeatHold`, `WaitlistEntry`, `Booking`, `DemoPayment`, `IssuedTicket`, `TicketCheckIn` |

## Architecture

### Backend: `apps/api/src`

The API is a modular monolith: Express routes call controllers, domain services, and Prisma-backed repositories.

- **Entrypoints and configuration:** `server.ts`, `app.ts`, `config/env.ts`
- **Authentication and core routes:** `auth-routes.ts`, `event-routes.ts`, `booking-routes.ts`, `admin-routes.ts`
- **Event discovery:** `event-ingestion-service.ts`, `event-adapters.ts`, `ingestion-scheduler.ts`, `geocoding-service.ts`
- **Smart discovery and guide:** `smart-discovery-service.ts`, `hybrid-search-service.ts`, `embedding-service.ts`, `llm-router.ts`, `tickora-guide-service.ts`
- **Bookings and inventory:** `booking-service.ts`, `booking-history-service.ts`, `cancellation-service.ts`, `seat-service.ts`, `seat-layout.ts`, `waitlist-service.ts`
- **Media and event context:** `media-service.ts`, `weather-service.ts`

The ingestion adapters support configured `HTML_JSONLD`, `ICS`, `RSS`, and `API_JSON` feeds, plus Ticketmaster and Wikidata integrations. Ticketmaster requires an API key. The source scheduler starts after API boot and then runs every 30 minutes; it can be disabled with `ENABLE_AUTO_INGESTION=false`. Source availability and permissions remain subject to the source provider.

Booking, seat holds, inventory updates, and check-in use database transactions and row-level locking where needed to prevent competing requests from claiming the same inventory. Seat holds expire after 10 minutes; waitlist offers have a separate 15-minute expiry.

### Frontend: `apps/web/src`

The web app is organized by feature, with shared components, hooks, state, types, and API helpers.

**Routes in `App.tsx`:**

| Route | Page | Access |
| --- | --- | --- |
| `/`, `/map` | `DiscoverPage` | Public |
| `/city/:cityName`, `/category/:categoryName` | Filtered `DiscoverPage` | Public |
| `/events/:code` | `EventDetailsPage` | Public |
| `/submit` | `SubmitEventPage` | Public |
| `/login`, `/register` | `AuthPage` | Public |
| `/my-tickets` | `MyBookingsPage` | Signed in |
| `/profile` | `ProfilePage` | Signed in |
| `/admin` | `AdminStudioPage` | Admin |

**Key modules:**

- **Map:** `MapView.tsx` provides OpenFreeMap light/dark styles with an OpenStreetMap raster fallback, zoom-aware clusters, category-colored event points and poster markers, city focus/dimming, “Search this area,” and map/list hover synchronization.
- **Ticketing and seating:** `BookingDialog.tsx` and `SeatMapSelector.tsx` handle external booking previews and managed-event seat selection/holds.
- **AI event guide:** `TickoraGuideWidget.tsx` streams guide responses and event suggestions when a configured provider is available.
- **Administration:** `AdminStudioPage.tsx`, `EventSourcesPanel.tsx`, and `TicketCheckInPanel.tsx` provide event/source management, analytics, and ticket check-in.

### Event source and booking separation

External events retain their provider attribution and official links. An external seating visualization is explicitly marked as preview-only; checkout continues to the source's official URL, with no TICKORA seat hold or QR issuance.

TICKORA-managed demo events use TICKORA inventory. Seat holds are transactional and expire after 10 minutes. A successful simulated payment converts the selected inventory into a booking and individual tickets; failed or cancelled outcomes do not issue tickets. This demo flow is not a payment provider.

## API overview

The API is served under `/api`. Authentication is cookie-based; admin endpoints also enforce the admin role.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health`, `/health/details` | Basic health and dependency/provider status |
| `POST` | `/auth/register`, `/auth/login`, `/auth/logout` | Account registration and session actions |
| `GET` | `/auth/me` | Current account |
| `GET` | `/events`, `/events/search` | Browse and filter events |
| `POST` | `/events/discover` | Natural-language event discovery |
| `GET` | `/events/stats`, `/events/stream` | Event statistics and event stream |
| `POST` | `/events/submit` | Submit a community event |
| `GET` | `/events/:id`, `/events/:id/related`, `/events/:id/weather` | Event details and related context |
| `GET`, `POST`, `PUT`, `DELETE` | `/events` and `/events/:id` | Admin-managed events |
| `GET` | `/events/:id/seat-map` | Seat inventory or an external-event seating preview |
| `POST`, `DELETE` | `/events/:id/holds` | Hold selected seats or release current holds |
| `GET` | `/events/:id/waitlist/me` | Current user's waitlist status |
| `POST`, `DELETE` | `/events/:id/waitlist` | Join or leave a waitlist |
| `GET` | `/events/saved` | List saved events |
| `POST`, `DELETE` | `/events/:id/save` | Save or unsave an event |
| `GET` | `/events/:id/ics` | Download an event calendar entry |
| `GET` | `/feeds/:city.ics`, `/feeds/:city.xml` | City event calendar feeds |
| `POST` | `/guide/chat` | TICKORA Guide streaming chat |
| `GET` | `/media/poster/:eventId` | Optimized event poster |
| `GET` | `/bookings/me` | Current user's bookings |
| `POST` | `/bookings/demo-payments` | Simulated demo checkout |
| `POST` | `/bookings/:id/cancel` | Cancel an eligible booking |
| `GET` | `/admin/events`, `/admin/analytics`, `/admin/llm-status` | Admin listings and operational status |
| `GET`, `POST`, `PATCH`, `DELETE` | `/admin/sources` and `/admin/sources/:id` | Manage event sources |
| `POST` | `/admin/sources/:id/sync`, `/admin/sources/sync-all` | Trigger source sync |
| `GET` | `/admin/submissions` | List community submissions |
| `POST` | `/admin/submissions/:id/moderate` | Moderate a submitted event |
| `POST` | `/admin/verify-ticket` | Validate and check in a ticket |

An API specification is available at [`docs/openapi.yaml`](docs/openapi.yaml).

## Local development

### Requirements

- Node.js 22 or newer and npm
- Docker Desktop with Docker Compose, or a PostgreSQL 16+ database

### Install and configure

From the repository root:

```powershell
npm ci
Copy-Item .env.example .env
```

Set a unique `JWT_SECRET` of at least 32 characters, configure the admin account, and confirm `DATABASE_URL` points to your PostgreSQL database. The values in `.env.example` are development placeholders. Never commit `.env` or real provider credentials.

Optional provider settings include:

- `TICKETMASTER_API_KEY` for Ticketmaster event discovery
- `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, or `NVIDIA_API_KEY` for hosted LLM providers
- `OLLAMA_BASE_URL` and `OLLAMA_MODEL` for a local Ollama provider
- `LLM_PROVIDER` to select an explicit provider; otherwise the router uses its configured provider order
- `ENABLE_AUTO_INGESTION=false` to turn off the periodic source scheduler

### Start PostgreSQL and initialize data

Start the included PostgreSQL service:

```powershell
docker compose up -d --wait postgres
```

Generate Prisma Client, apply migrations, seed the configured admin account and optional demo events, then register and sync the configured public event sources:

```powershell
npm run db:generate
npm run db:deploy
npm run db:seed
npm run db:seed:demo
npm run db:sync:sources
```

Demo event seeding is repeatable. To remove events created by the demo seeder, run `npm run db:seed:demo:remove`. Unbooked seeded events are deleted; seeded events with bookings are cancelled and kept, and user/booking records are not deleted.

### Run the applications

Open two terminals:

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

Open **http://localhost:5180**. The API listens on **http://localhost:4001** and Vite proxies `/api` requests to it. Check **http://localhost:4001/api/health** for API health. OpenFreeMap and OpenStreetMap tiles require an internet connection.

### Demo booking walkthrough

1. Register a customer account, or sign in with the admin account created by `npm run db:seed`.
2. Open a **DEMO** event, choose a ticket tier or available seats, and complete checkout using a simulated outcome.
3. After a successful demo checkout, open **My Tickets** to view or print each ticket's QR code.
4. Sign in as an admin, open Admin Studio, and scan a ticket or enter its code. A second check-in is rejected as already used.

Demo payment methods and outcomes are simulations. No real funds move and no real payment credentials are requested.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev:api` | Start the API in watch mode |
| `npm run dev:web` | Start the Vite development server |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:deploy` | Apply committed migrations |
| `npm run db:migrate` | Create/apply a development migration |
| `npm run db:seed` | Create or update the configured admin account |
| `npm run db:seed:demo` | Add or update synthetic managed demo events |
| `npm run db:seed:demo:remove` | Safely remove or cancel seeded demo events |
| `npm run db:sync:sources` | Register configured public sources and run an initial sync |
| `npm run typecheck` | Type-check application and test code |
| `npm test` | Run unit, component, and HTTP tests |
| `npm run test:integration` | Run database-backed integration tests |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run build` | Build API and frontend |

Integration tests need a **disposable PostgreSQL database**. Do not point them at production data.

## Verification and limitations

Run the local checks:

```powershell
npm run typecheck
npm test
npm run build
```

For database-backed coverage, configure `DATABASE_URL` for a disposable database before running `npm run test:integration`. See [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) for recorded results and known limitations.

- Public source data can change or become unavailable; actual coverage depends on the configured provider/feed and its terms.
- External event seating is a visual estimate only and does not reserve inventory. Users are sent to the official event or ticket source.
- Seat-hold status is refreshed through API requests; the app does not use a WebSocket live-seat feed.
- Demo payments are not real payments and must not be used to collect money.
- Browser camera scanning requires a supported browser and camera permission; manual ticket-code entry is also available.

## Third-party attributions

See [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) for project attributions and license notices.

## License

No project license is currently included. All rights remain with the project author unless a license is added.
