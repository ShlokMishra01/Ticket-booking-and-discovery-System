<div align="center">
  <img src="docs/tickora-banner.svg" alt="Tickora — find your next live experience" width="100%">
</div>

<div align="center">

**Discover what's happening around you.**

[Explore the code](#project-overview) · [Get started](#run-locally) · [How it works](#how-tickora-works) · [API](#api-at-a-glance)

</div>

# Tickora

Tickora is a full-stack event discovery and ticketing demo. Explore events in a map or list, search by city and category, compare ticket tiers, and book a place. A successful demo checkout creates individual QR-code tickets that attendees can view and print. An admin can scan a ticket or enter its code to validate it and check the attendee in.

> [!IMPORTANT]
> **Payments are simulated.** Tickora does not process real money or collect real card or UPI details. Seeded events, venues, organizers, and event descriptions are fictional demo content, not real listings.

## Project overview

| Area | Technology |
| --- | --- |
| Web app | React, TypeScript, Vite, Tailwind CSS |
| Maps | MapLibre GL with OpenStreetMap tiles |
| API | Node.js, Express, TypeScript, Zod |
| Data | PostgreSQL, Prisma ORM, committed SQL migrations |
| Authentication | JWT-based authentication in an HTTP-only cookie; role-protected admin routes |
| Tickets | QR-code generation with `qrcode`; camera scanning with ZXing |
| Tests | Vitest, React Testing Library, Supertest, Playwright, PostgreSQL integration tests |

## What you can do

- **Discover events:** browse a map or list, search and filter by city, category, dates, and price, and open event details.
- **Compare tickets:** view organizers, cancellation information, availability, and ticket tiers.
- **Try checkout safely:** choose a simulated Demo UPI or Demo Card method and test success, failure, or cancellation outcomes. Only successful demo payments reserve inventory and issue tickets.
- **Manage tickets:** view booking history and individual QR tickets, print tickets, or cancel an eligible booking.
- **Check in attendees:** admins can scan a QR code with a supported camera or enter a ticket code. Check-ins are audited and repeat scans are rejected.
- **Explore sample data:** seed 36 clearly labeled fictional events across 12 Indian destinations, and safely remove the demo events later.
- **Manage events:** admins can create and update events, add seats, and view events from Admin Studio.

## Run locally

### Requirements

- Node.js 22 or newer and npm
- Docker Desktop with Docker Compose, or another PostgreSQL 16+ database

### 1. Install and configure

```powershell
npm ci
Copy-Item .env.example .env
```

Edit `.env` before starting the app:

- Set `JWT_SECRET` to a unique random value of at least 32 characters.
- Set a unique `ADMIN_EMAIL` and `ADMIN_PASSWORD` (at least 12 characters).
- Keep `DATABASE_URL` aligned with your PostgreSQL connection.

The checked-in environment file contains development placeholders only. Do not use its example credentials or commit your `.env` file.

### 2. Start PostgreSQL and initialize the database

To run the included PostgreSQL service:

```powershell
docker compose up -d --wait postgres
```

Then generate the Prisma client, apply migrations, create or update the configured admin account, and add clearly labeled demo events:

```powershell
npm run db:generate
npm run db:deploy
npm run db:seed
npm run db:seed:demo
```

The demo seed is repeatable. To remove its events later:

```powershell
npm run db:seed:demo:remove
```

Only events owned by the demo seeder are removed. A seeded event with existing bookings is cancelled and preserved; bookings and user accounts are not deleted.

### 3. Start the API and web app

Run each command in its own terminal:

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

Open **http://localhost:5180**. The API listens on **http://localhost:4001** and Vite proxies `/api` requests to it. The health endpoint is http://localhost:4001/api/health. Map tiles are fetched from OpenStreetMap, so the map needs an internet connection.

### 4. Try the booking and check-in flow

1. Register a customer account or sign in with the admin account configured during seeding.
2. Open a listing marked **DEMO**, choose a ticket tier and quantity, then complete checkout with one of the simulated outcomes.
3. For a successful outcome, open **My Tickets** to view or print the individual QR tickets.
4. Sign in as an admin, open Admin Studio, then scan a ticket or enter its code to check it in. Scanning it again reports that it has already been used.

Failed or cancelled demo payments issue no tickets and reserve no inventory. The app does not provide production payment processing.

## Configuration and safety

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret used for signing authentication tokens (minimum 32 characters) |
| `JWT_EXPIRES_IN` | Token lifetime; defaults to `1h` |
| `PORT` | API port; `.env.example` sets `4001` for the local Vite proxy (code fallback: `4000`) |
| `CLIENT_ORIGIN` | Allowed web origin; `.env.example` sets `http://localhost:5180` (code fallback: `http://localhost:5173`) |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | Account created by `npm run db:seed` |
| `DEMO_PAYMENTS_ENABLED` | Demo-payment toggle for production; payment flows are enabled in non-production environments |

Demo payments are not a substitute for a payment provider. In production, the API disables the demo payment route unless `DEMO_PAYMENTS_ENABLED=true`; do not enable it as a way to accept real payments.

## Useful commands

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Type-check application and test code |
| `npm test` | Run unit, component, and HTTP tests |
| `npm run test:integration` | Run database-backed API and concurrency tests against `DATABASE_URL` |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run build` | Build both API and web app |
| `npm run build:api` | Compile the API |
| `npm run build:web` | Build the frontend |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:deploy` | Apply committed migrations |
| `npm run db:seed` | Create or update the configured admin account |
| `npm run db:seed:demo` | Add or update the fictional demo events |
| `npm run db:seed:demo:remove` | Safely remove or cancel seeder-owned demo events |

**Integration tests need a disposable database.** They create and clean up fixture records; do not point them at production data.

## How Tickora works

### Booking and ticket lifecycle

The API validates the selected event and ticket tier, then processes the simulated payment and booking in a database transaction. Successful checkouts atomically update inventory and issue one unique, random ticket token per ticket. Failed and cancelled checkouts do not decrement inventory or issue tickets. Idempotency keys protect payment requests against accidental duplicate submissions.

Each ticket QR contains its own validation token. Admin check-in validates that token, updates the ticket state atomically, and records an audit entry. A cancelled or refunded ticket cannot be checked in.

### Architecture

The project is a modular monolith. Express routes pass requests to controllers and services; Prisma repositories handle database access. PostgreSQL transactions and row locks protect inventory changes and cancellation flows.

```text
apps/
  api/src/                 Express API: routes, controllers, services, repositories
  web/src/                 React app: discovery, maps, booking, tickets, admin
prisma/
  schema.prisma            Database models
  migrations/              Versioned schema migrations
  seed.ts                  Admin account seeder
  seed-demo.ts             Repeatable synthetic event seeder
tests/
  integration/             API lifecycle, booking, and ticket-flow tests
docs/
  openapi.yaml             API specification
  TEST_REPORT.md           Recorded verification results and limitations
```

### API at a glance

All endpoints are prefixed with `/api`. Protected routes require authentication; event management and ticket verification require an admin account.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | API health check |
| `POST` | `/auth/register` | Register a customer |
| `POST` | `/auth/login` | Sign in |
| `POST` | `/auth/logout` | Sign out |
| `GET` | `/auth/me` | Get the current account |
| `GET` | `/events` | Browse and filter events |
| `GET` | `/events/:id` | Get an event by ID or code |
| `POST`, `PUT`, `DELETE` | `/events` and `/events/:id` | Admin event management |
| `POST` | `/events/:id/add-seats` | Add event inventory (admin) |
| `GET` | `/bookings/me` | List the signed-in user's bookings |
| `POST` | `/bookings/demo-payments` | Run a simulated demo checkout |
| `POST` | `/bookings/:id/cancel` | Cancel an eligible booking |
| `GET` | `/admin/events` | Admin event list |
| `POST` | `/admin/verify-ticket` | Validate and check in a ticket |

## Verification

Run the checks from the repository root:

```powershell
npm run typecheck
npm test
npm run build
```

For PostgreSQL-backed integration coverage, configure `DATABASE_URL` to point to a disposable database and run `npm run test:integration`. See [the test report](docs/TEST_REPORT.md) for recorded results and known limitations.

## License

No license file is currently included. All rights remain with the project author unless a license is added.
