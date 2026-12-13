# Verification report

Run these commands from the repository root. PostgreSQL was verified locally on 127.0.0.1:5432. The `tickora` database was created because it was absent, and its tables and applied migration were verified. The integration fixtures use unique test records and clean them up; do not run them against production data.

## Local execution

| Check | Latest recorded result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 36 passed, 4 integration cases skipped (integration tests run separately) |
| `npm run typecheck` | Passed |
| `npm run build` | Passed (Vite reports the MapLibre chunk size; map code is lazy loaded) |
| `npm run test:e2e` | Attempted; runner stalled during browser startup in the managed Windows sandbox, so no browser-test result is claimed |
| `npm run test:integration` | 4 passed: 20 competing bookings for five seats, rollback, concurrent cancellation/ownership, and HTTP registration/login/event CRUD/search/booking/cancellation |

The API and frontend servers are running on ports 4001 and 5180. The browser tests still need a successful run outside this sandbox. Vite reports the MapLibre chunk above its 500 kB warning threshold; this chunk is lazy loaded.
