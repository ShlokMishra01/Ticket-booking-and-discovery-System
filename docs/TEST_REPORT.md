# Verification report

Run these commands from the repository root. The unit and component suite runs without a database. PostgreSQL transaction cases require a disposable PostgreSQL database configured in `.env`; CI provisions PostgreSQL 16 and runs them.

## Local execution

| Check | Latest recorded result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 36 passed, 3 database cases skipped |
| `npm run build` | Passed (Vite reports the MapLibre chunk size; map code is lazy loaded) |
| `npm run test:e2e` | Not verified locally: the runner stalled during browser startup in the managed Windows sandbox after Chromium installation |
| `npm run test:integration` | Not run: no PostgreSQL service is available in the current environment |

Update this report after rerunning checks. A skipped database case is not evidence of transaction behavior; execute the integration suite against PostgreSQL before release.
