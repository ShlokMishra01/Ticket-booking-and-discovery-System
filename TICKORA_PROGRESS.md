# TICKORA Progress

Updated 14 December 2026.

## Implemented & Verified

- **Real Event Discovery & Automated Crawler**:
  - Registered 16 permitted public Indian event sources in `prisma/seed-sources.ts` (Bangalore International Centre Tribe API + Meetup public Schema.org JSON-LD city feeds + Serendipity Arts Festival).
  - Crawled and stored **94** genuine upcoming physical-venue external events across **13 Indian cities** (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`, `Kolkata`, `Jaipur`, `Ahmedabad`, `Kochi`, `Chandigarh`, `Lucknow`, `Indore`), plus **36** clearly labeled demo events.
  - Hardened `event-ingestion-service.ts` and `ingestion-scheduler.ts` with 30-minute scheduled sync, singleton scheduler guard, per-source in-flight lock, SHA-256 conditional hash caching, retry with exponential backoff, SSRF URL validation, online-only event filtering, HTML entity decoding, city normalization, and stale-event marking without deleting valid records.
- **Trustworthy Catalog**:
  - Added `priceKnown`, `hasVerifiedCoordinates`, `lastSeenAt`, and `lastVerifiedAt` (`20261214010000_ingestion_trust_timestamps`).
  - Undisclosed prices display `"Check source"` / `"Price on source"` instead of `"Free"`.
  - `MapView` only plots markers with verified coordinates; unpinned city events remain visible in list/search results.
- **Interactive Seat Maps, Holds, Waitlists & QR Verification**:
  - `SeatMapSelector` supports Cinema, Stadium, Concert, Theatre, Auditorium, and General Admission layouts backed by `Seat`, `SeatHold` (10-minute `FOR UPDATE` holds), and `WaitlistEntry` (FIFO promotion on cancellation).
  - Demo checkout issues per-seat QR tokens; Admin Studio verifies and checks in tickets atomically and rejects duplicate scans.
- **Verification**:
  - `npm run typecheck`: passed.
  - `npm run build`: passed.
  - `npm test`: 44 passed (4 DB integration files skipped by default).
  - `npm run test:integration`: 6/6 PostgreSQL integration tests passed on disposable DB.
  - `npm run test:e2e`: 3/3 Playwright tests passed.
  - Live full-stack Playwright E2E flow passed against running API (`4001`) and Web (`5180`).
