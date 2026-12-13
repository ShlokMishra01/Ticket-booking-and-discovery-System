# TICKORA

**Discover what's happening around you.**

TICKORA is a map-first event discovery and ticket booking application. Browse upcoming events by place, date, category and price; book tickets against live seat inventory; and manage bookings from a personal ticket list. Administrators can publish and update events and add seats.

## Stack

- React, TypeScript, Vite, Tailwind CSS, React Router and TanStack Query
- MapLibre GL JS with OpenStreetMap raster tiles and clustered event markers
- Express, TypeScript, Zod, bcrypt and short-lived JWT access cookies
- PostgreSQL and Prisma migrations
- Vitest, React Testing Library, Supertest and PostgreSQL integration tests
- Docker Compose for local PostgreSQL

## Local setup

Requirements: Node.js 22 or newer, npm, and Docker Compose (or a PostgreSQL 16 database you can use for development).

1. Install packages and prepare the environment:

   ```sh
   npm ci
   Copy-Item .env.example .env  # PowerShell
   # cp .env.example .env       # macOS/Linux
   ```

2. In `.env`, set a unique `JWT_SECRET` with at least 32 characters and a unique `ADMIN_PASSWORD` with at least 12 characters. The example values are placeholders.

3. Start PostgreSQL and apply the migration:

   ```sh
   docker compose up -d --wait postgres
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

   The seed command creates or updates the single admin account named by `ADMIN_EMAIL`. Public registration always creates a customer account.

4. Start the API and web application in separate terminals:

   ```sh
   npm run dev:api
   ```

   ```sh
   npm run dev:web
   ```

   Open `http://localhost:5173`. Vite proxies `/api` calls to the API on port 4000. The map loads OpenStreetMap tiles from the browser, so map tiles need an internet connection.

## Useful commands

| Command | Purpose |
|---|---|
| `npm test` | Unit, component and HTTP tests; database integration tests are skipped unless explicitly enabled |
| `npm run test:integration` | Run PostgreSQL concurrency and rollback tests against the database in `DATABASE_URL`; use a disposable test database |
| `npm run typecheck` | TypeScript check for application and test code |
| `npm run build:api` | Compile the API into `dist/api` |
| `npm run build:web` | Build the frontend into `dist/web` |
| `npm run build` | Build both applications |
| `npm run db:migrate` | Create/apply a development migration |
| `npm run db:deploy` | Apply committed migrations in a deployment environment |
| `npm run db:seed` | Ensure the environment-configured admin account exists |

`npm run test:integration` is destructive only to rows created by its fixtures, but it still requires a **disposable PostgreSQL database**. It removes those fixture bookings, events and users after each test. Do not point it at a production database.

## Application behavior

- **Discover:** upcoming published events with search, date, price, category, venue and city filters. The list can load additional pages.
- **Explore Map:** real event coordinates, marker clustering, clickable event previews, a map/list toggle, map-bound search, and mobile preview placement. Selecting a city is available through the city field. Browser geolocation starts only after the user clicks the location control; the browser then asks for permission.
- **Accounts:** registration, login and logout. The JWT is held in a short-lived `HttpOnly`, `SameSite=Lax` cookie; the browser stores only the display profile in tab-scoped session storage.
- **Bookings:** integer ticket quantities, booking-time unit-price snapshots, computed totals, current user's history, and owner-only cancellation before the event starts.
- **Admin Studio:** publish, edit and delete events and add seats. The API checks admin role and ownership rules; events with bookings cannot be deleted.
- **No sample events are seeded.** Discovery remains empty until an admin publishes genuine event details and coordinates.

## Architecture

The codebase is a modular monolith. API routes delegate through controllers and services to Prisma repositories. The booking repository locks the event row in PostgreSQL before changing inventory and creates the booking in the same transaction. Cancellation locks the event, checks the booking owner and confirmed state, then marks the booking cancelled and restores inventory in one transaction.

```text
apps/api/src/{routes,controllers,services,repositories,domain,schemas,middleware,db,shared}
apps/web/src/{pages,features,components,hooks,lib,state,types}
prisma/schema.prisma
prisma/migrations/
tests/integration/
docs/openapi.yaml
```

```mermaid
erDiagram
  USER ||--o{ BOOKING : places
  EVENT ||--o{ BOOKING : receives
  USER {
    uuid id PK
    string email UK
    string password_hash
    enum role
  }
  EVENT {
    uuid id PK
    string code UK
    string name
    string category
    string venue_name
    string city
    string timezone
    float latitude
    float longitude
    datetime starts_at
    decimal ticket_price
    int total_seats
    int available_seats
  }
  BOOKING {
    uuid id PK
    uuid user_id FK
    uuid event_id FK
    int tickets
    decimal unit_price_snapshot
    decimal total_price
    datetime booked_at
    enum status
  }
```

PostgreSQL constraints enforce unique account email and event code, valid geographic ranges, positive booking quantity, nonnegative prices and valid seat counts. Application-level Zod validation rejects malformed input before the database.

## API

The OpenAPI document is [docs/openapi.yaml](docs/openapi.yaml). Main routes:

| Method and path | Access | Action |
|---|---|---|
| `POST /api/auth/register` | Public | Register a customer |
| `POST /api/auth/login` | Public, rate limited | Log in and set the access cookie |
| `POST /api/auth/logout` | Public | Clear the access cookie |
| `GET /api/auth/me` | Signed in | Return the current user |
| `GET /api/events` | Public | Browse upcoming published events |
| `GET /api/events/search` | Public | Search using the same filters as the event list |
| `GET /api/events/:id` | Public | Read by UUID or event code |
| `POST /api/events` | Admin | Create an event |
| `PUT /api/events/:id` | Admin | Update event details |
| `DELETE /api/events/:id` | Admin | Delete an event that has no bookings |
| `POST /api/events/:id/add-seats` | Admin | Add total and available seats |
| `POST /api/events/:id/book` | Signed in | Reserve tickets atomically |
| `GET /api/bookings/me` | Signed in | List the caller's bookings |
| `POST /api/bookings/:id/cancel` | Booking owner | Cancel once before the event starts |
| `GET /api/admin/events` | Admin | List all events, including past and cancelled events |

Search accepts name/query, venue, city, category, date range, minimum/maximum price, complete map bounds (`west`, `south`, `east`, `north`), or paired latitude/longitude with a radius up to 500 km. All filters can be combined.

## Test-driven development and test report

The Git history starts with failing ticket-rule and sold-out-card tests, followed by their passing implementations. The booking transaction integration suite includes 20 competing reservations for five seats, concurrent cancellation, owner enforcement and transaction rollback. Those database cases must be run against PostgreSQL; they have not been executed on this machine because no PostgreSQL server, `psql`, Docker or Podman runtime is available.

Run `npm test`, `npm run typecheck`, `npm run build:api` and `npm run build:web` for the local checks. The checked-in [test report](docs/TEST_REPORT.md) records the latest actual results and notes database tests that could not run.

## Screenshots

Screenshots of the running application belong in `docs/screenshots/`. They should be captured against a running PostgreSQL database with real admin-entered events; no sample event content is included to make a screenshot look populated.

## Assessment compliance checklist

- [x] Registration, login, secure password hashing, JWT authentication and admin role checks
- [x] Event CRUD, unique event codes, search filters and seat addition
- [x] Owner-only booking history and cancellation
- [x] Booking-time price snapshots, event start checks and inventory constraints
- [x] Map-first event exploration, map bounds and radius query support
- [x] Fresh Git repository and AI co-author trailers on AI-assisted commits
- [x] README setup, API and architecture documentation, and AI usage disclosure
- [ ] Execute PostgreSQL integration/concurrency tests on a real PostgreSQL service
- [ ] Capture application screenshots with real database records
- [ ] Save a complete, unedited export/copy of every AI assessment conversation under `prompts/` (see note below)
- [ ] Publish a public repository or create a Git bundle for submission

## My AI Usage

I used **OpenAI Codex** to help inspect the assessment, plan the architecture, implement backend and frontend code, draft tests and documentation, debug build/type errors, and review security and database transaction choices. The assistant also helped structure the initial test-first commits; the code and test results in this repository are the actual artifacts, not claimed coverage figures.

AI assistance accelerated scaffolding and helped identify issues during implementation, including dependency advisories and route/build problems. It also required careful human review: I checked generated changes against the assessment, kept the event dataset empty instead of inventing listings, and have not claimed the PostgreSQL concurrency suite passed when a database was unavailable.

The assessment requires complete unedited AI conversation exports or copies in `prompts/`. Codex does not expose a conversation export through the tools available in this session, so no partial or reconstructed transcript is included. Add the original export/copy before submitting.
