# TICKORA Demo Progress

Updated 13 December 2026.

## Implemented

- Added 36 synthetic future events across 12 Indian destinations and multiple event categories. Every listing is marked DEMO and its description says the event and organizer are fictional. Events have stable demo ownership keys, realistic city coordinates, and two or three price/inventory tiers.
- `npm run db:seed:demo` is safe to repeat and only updates rows carrying this seeder's ownership key. `npm run db:seed:demo:remove` deletes only unbooked demo events; booked demo events are cancelled and preserved. No user or booking records are deleted.
- Added additive schema migration `20261213010000_demo_payments_tickets` for event demo metadata, ticket tiers, demo payments, issued per-ticket QR tokens, and check-in audit rows. It has been applied to the configured local database with `prisma migrate deploy`; the demo seed was run twice (36 created, then 36 updated).
- Demo event checkout offers Demo UPI/Card plus explicit success, failure and cancellation outcomes. The API uses idempotency keys, event row locks and transactional inventory updates. Failures and cancellations create no tickets and reserve no inventory. Production demo checkout stays disabled unless `DEMO_PAYMENTS_ENABLED=true` is explicitly set.
- Successful demo bookings issue a unique, random token per ticket. My Tickets renders real QR codes locally, shows payment/ticket state and supports printing. Admin Studio includes camera QR scanning where browser support permits and manual token verification. Admin check-in is atomic, audited and rejects repeat scans. Booking cancellation restores inventory once, marks demo payments refunded and prevents cancellation after check-in.
- The map now opens on a national India view. Existing cluster, viewport, filters and event-list sync remain in use.

## Run it

1. Ensure PostgreSQL is running; configure `.env` from `.env.example`, then run `npm run db:deploy` and `npm run db:seed:demo`.
2. In two local Windows terminals, run `npm run dev:api` and `npm run dev:web`; open `http://localhost:5180`.
3. Register/login, open any clearly labeled DEMO listing, choose ticket type and quantity, leave Demo success selected, and finish checkout. For assessment demos, select Demo failure or Cancel payment to verify no ticket is issued.
4. Open My Tickets for each unique QR. Admin users can open Admin Studio, scan the QR or paste its token, and verify/check in. A second scan reports “Already used”.

## Verification and limits

- `npm run typecheck`: passed.
- `npm test`: 36 passed, 5 database tests skipped by default.
- `npm run build`: API and frontend builds succeeded. Vite reports large chunks (including MapLibre and the newly added QR tooling) and harmless dependency annotation warnings.
- PostgreSQL integration suite passed **5/5** on a separately created temporary local database. That database was removed after the test run; the configured `tickora` database was not used for integration fixtures.
- No external payment processor is used. Demo payment state is intentionally simulated; no real money or actual card/UPI credentials are involved. Synthetic events are not real listings, and there is no external event feed.
- Remaining product scope: artist/organizer source attribution for real listings, native per-ticket detail/download pages, more sophisticated chat understanding/ranking and production organizer/payment-provider onboarding.
