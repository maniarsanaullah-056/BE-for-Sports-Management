# Sports Management SaaS API

First module: Node.js, Express, Mongoose connection and health checks. This branch deliberately excludes authentication, tenant operations, venues, booking and payment modules; each goes in a separate review branch. No payment gateway is planned.

## Run locally

1. Use Node.js 22 or newer and run `npm ci`.
2. Copy `.env.example` to `.env`; set `MONGODB_URI` to the Sports Management database connection. Keep this file private. Use an isolated database, not another project's database.
3. Run `npm run dev`. Verify `GET http://127.0.0.1:5100/api/health`. `/api/health/live` checks the HTTP process without a DB check.
4. Run `npm test`. The health tests inject a database check; they do not need a database or write any records.

Use a MongoDB replica set or Atlas before implementing transactional slot claims. Later branches will add schemas and indexes; connecting and pinging alone does not create a database or collections.

## Auth and Tenancy (local module)

- Configure APP_ORIGIN to the exact frontend origin. Use the same hostname spelling for browser and API in development. The API will not accept cross-site browser writes.
- Set SPORTS_SUPER_ADMIN_EMAIL and SPORTS_SUPER_ADMIN_PASSWORD in your private environment, and run npm run admin:bootstrap. Remove these settings after the one-time setup. No public customer accounts are created.
- POST /api/auth/login authenticates; GET /api/auth/me reads the current session; POST /api/auth/logout revokes it.
- A Super Admin can use GET or POST /api/platform/businesses. POST provisions an owner and returns a single-use 24-hour invite; pass it privately to the owner. Owner sets their own password with POST /api/auth/owner-invite/accept.
- GET /api/workspace derives the client business from the session, not from a client-supplied business ID. Owner visibility is isolated. Login and invite acceptance are rate limited in MongoDB.
- Use a MongoDB replica set for transactional owner provisioning and invite redemption. Production Super Admin sign-in is deliberately blocked until MFA is implemented; do not deploy this branch as a complete production auth release.

## Venues and spaces (local module)

- Owners use GET/POST /api/workspace/venues and PUT/DELETE /api/workspace/venues/:venueId. Each venue includes its timezone and parking details.
- GET/POST /api/workspace/venues/:venueId/spaces and PUT/DELETE with /:spaceId manage the individual indoor/outdoor courts or grounds. Hours use local integer hours, day 0 = Sunday, and end is exclusive.
- DELETE archives (does not delete historical records). Only active venues/spaces are visible on GET /api/public/:slug/venues. The next booking module owns current-slot availability and reservation-aware closure rules.

## Bookings and availability (local module)

- Public: GET /api/public/:slug/spaces/:spaceId/availability?day=YYYY-MM-DD&hours=2. Only future eligible slots show. POST /api/public/:slug/bookings requires Idempotency-Key and a UTC start time; guest submits name, phone, sport, player count and hours. Pending slot holds default to 30 minutes and can be configured with BOOKING_HOLD_MINUTES.
- POST /api/public/:slug/bookings/track requires the booking reference plus phone. Owner routes: GET /api/workspace/bookings and POST /api/workspace/bookings/:bookingId/status with status confirmed, declined, cancelled or completed. Completion before scheduled end is rejected by the server.
- The unique tenant/space/hour index is shared by every booking. Booking and all hourly claims commit together on a replica set. Expired holds are ignored by availability and reclaimed when overlapped by a new request. Booking closure/maintenance support and an expiry sweep are later modules.
- For the concurrency integration test, point SPORTS_TEST_MONGODB_URI at a dedicated disposable MongoDB replica set, then run npm test. The test uses a new uniquely named database and drops only that database. Never point the test at production. Without this variable the real MongoDB test explicitly skips.

## Manual booking ledger (local module)

- Owners read or add entries at GET/POST /api/workspace/bookings/:bookingId/payments. A POST takes an Idempotency-Key plus kind (advance, final, refund), method (cash, bank_transfer, online_transfer), amountMinor, optional reference and mandatory refund reason.
- Record only money already verified or returned outside the app. No bank connection, gateway, receipt submission, transfer, or payment processing. History is append-only. An active booking can refund an overpayment; a cancelled/declined/expired booking can refund available settled receipts with no automatic cancellation fee.

## Platform overview (local module)

GET /api/platform/overview is Super Admin only. It returns aggregate client usage and activity timestamps, not guest contact details or payment data. The API logs the overview access as an audit event. The overview lists up to 100 businesses and explicitly flags truncation; top-level totals cover all businesses.
