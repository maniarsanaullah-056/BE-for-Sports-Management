# Sports Management System — Backend

A fresh single-business API for a guest client and one Admin. Express, ES modules, MongoDB/Mongoose, Zod, bcrypt and JWT. Currency: PKR integer rupees. Business timezone: Asia/Karachi.

## Phase 1: setup and authentication

Run Node.js 22+ and use a MongoDB replica set (Atlas or local replica set). Use a **new database** (`sports_management_v2`) rather than the previous multi-tenant database. No existing data is migrated or deleted.

1. `npm ci`
2. Copy `.env.example` to `.env`. Set a replica-set URI, a random JWT secret (at least 32 characters), the frontend origin, and admin credentials. Generate a secret locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Never commit the environment file.
3. `npm run admin:bootstrap` creates the sole admin once; later runs do not change their credentials. Remove ADMIN_PASSWORD from the environment after provisioning.
4. `npm run dev` (or `npm start`).

Base path: `/api/v1`. All JSON responses use `{ success, data }` or `{ success: false, error: { code, message, details? } }`. Admin state-changing requests require an allowed Origin header. In the browser use credentials: include. Production requires HTTPS and Secure cookies.

| Method | Route | Input |
|---|---|---|
| GET | /health/live | none |
| GET | /health | none |
| POST | /auth/login | email, password |
| GET | /auth/me | session cookie |
| POST | /auth/logout | session cookie |
| PATCH | /auth/password | currentPassword, newPassword |

Login returns the Admin profile; the JWT is sent only in an HttpOnly cookie. Logout revokes that session server-side. Password change revokes every session; sign in again. No signup, super admin, tenant creation, or guest account is exposed. Auth events are audited without credentials.

`npm run lint`, `npm test`: Jest/Supertest exercises HTTP endpoints with a disposable MongoDB replica set. Tests never use the real business database.

Phase 3 onward requires approval to continue.

## Phase 2: sports, services, venues, equipment and settings

Public reads: `GET /public/settings`, `/public/sports`, `/public/services`, `/public/venues` (optional sportId and area), `/public/venues/:slug`.
Admin routes support GET/POST on `/admin/{sports,services,venues,equipment}`, and GET/PATCH/DELETE on their `/:id` paths. Delete deactivates records so references and future historical snapshots are preserved. Admin GET/PATCH `/admin/settings` controls the singleton settings. All writes require the authenticated Admin session and approved Origin, and successful writes are audited.

List responses have `data` arrays plus `meta: {page,limit,total}`. Query parameters: page (1-based), limit (1–100), search (literal), and sort (name, -name, createdAt, -createdAt, updatedAt, -updatedAt). IDs are strings under `id`. Optional admin filters: isActive, sportId/area for venues, venueId/sportId for equipment. Public lists only show active records; active venues with no active sports are hidden. Venue detail includes its active rental equipment.

Sports/services: name, slug, description, image, isActive. Venues: name, slug, description, area, address, mapUrl, images, amenities, capacity, sports [{sportId,hourlyRate}], weeklyHours {monday..sunday:{openMin,closeMin,closed}}, isActive. Equipment: venueId, sportId, name, rentPrice, stock, isActive. Charges are integer PKR; minutes are 30-minute steps, openMin 0–1410, closeMin 30–1800 (next-day 06:00). The referenced sport must exist and rental equipment must match a sport offered by its venue.

Default settings: 0% sales tax, 30% advance, pending expiry 6h, cancellation free >=24h before start / 50% of advance otherwise. PATCH allows nested partial updates on socialLinks, paymentInstructions, cancellationPolicy. Public settings exposes only approved business contact/policy fields, not pending expiry or internal IDs. No sample catalog data is inserted.

Admin `POST /admin/uploads` accepts multipart `image` (one JPEG/PNG/WebP <=5 MB, signature checked). Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET to enable signed upload. Missing configuration returns 503; upload response is {url,publicId}. Real cloud credentials are not part of this repository.

## Phase 3: availability, quoting, booking, tracking

Guest APIs: GET /public/venues/:id/availability?date=YYYY-MM-DD returns openMin, closeMin, closed, busy. POST /public/bookings/quote calculates server-side pricing from the selection; POST /public/bookings takes customer name/phone, optional email/notes, venueId, sportId, date, startMin, endMin, players, equipmentMode and equipment [{equipmentId,qty}]. Returns bookingCode, pending status and breakdown. POST /public/bookings/track requires bookingCode and normalized phone; either mismatch returns the same 404.

All booking time arithmetic is Asia/Karachi, including absolute overnight slots. A unique venue/slot index and replica-set transaction prevent double-booking (pending also holds). Rental stock is checked per overlapping 30-minute slot and version writes serialize concurrent allocations. Server snapshots hourly rate, item rates, sales-tax/advance percentages, cancellation policy and calculated breakdown. Client totals are rejected. Codes are atomic yearly counters. No live demo bookings created.

## Phase 4: Admin operations

Admin GET/POST /admin/bookings, GET /admin/bookings/:id, PATCH /admin/bookings/:id/status and /reschedule. Admin creation may specify a nonnegative integer discount. Status changes are audited; completed and cancelled are final, early completion is rejected, cancellation releases all locks and snapshots the fee. Fee override requires a reason. Reschedule atomically replaces changed locks, keeps same-venue hourly and item rates/tax/advance snapshots, and validates capacity/availability; new venue requires compatible rentals.

GET /admin/calendar?from=&to= returns {bookings,blocks} overlapping the PKT date range. Admin CRUD /admin/blocks reserves maintenance/holiday slots through the same unique locks. Unpaid pending bookings expire after their snapshotted expiry or start time; one-minute scheduled sweep releases the locks transactionally.

## Phase 5: Finance and customers

GET /admin/invoices, /admin/invoices/eligible, /admin/invoices/:id; POST /admin/invoices {bookingId}. Non-cancelled bookings without an invoice are eligible (isFullyPaid flag); invoice numbers use the atomic yearly counter and one unique invoice per booking. Invoice breakdown snapshots are stored; current paid/balance/refund amounts reflect the immutable ledger.

GET/POST /admin/payments, POST /admin/refunds. Payment accepts exactly bookingId or invoiceNumber, integer amount, method, optional reference, date and explicit allowOverpayment. The first partial receipt is advance; subsequent receipts or full initial receipt are final. Refund accepts bookingId, amount, method, reason; cannot exceed net paid. No ledger edit/delete endpoints. Updates and audit records share a transaction. Cancellations have zero balance and cancellation-fee refund calculation.

GET /admin/customers groups bookings and balances by normalized phone. GET/POST/PATCH/DELETE /admin/expenses; delete voids and retains history. Voided expenses are excluded by default.

## Phase 6: inbox and feedback

POST /public/messages validates and stores guest name, phone, optional email, subject and message. GET /admin/messages supports status/search/pagination; PATCH /admin/messages/:id accepts {status:"read"|"unread"}. No public message list.

POST /public/feedback accepts optional name, rating 1–5 and comment; empty name is stored as Sports Guest. Feedback starts pending. GET /public/feedback exposes only approved entries; admin GET /admin/feedback and PATCH /admin/feedback/:id support moderation {status:"approved"|"rejected"|"pending"}. Public submissions are rate-limited; admin changes audited.

## Phase 7: dashboard, reports and CSV

GET /admin/dashboard returns today's PKT bookings, upcoming events, status counts, receipt/refund/balance/tax/expense/net-profit figures, and separate 12-month chart series. GET /admin/reports?from=&to=&groupBy=day|week|month returns date-range totals, zero-filled charts, net revenue per venue/sport, peak hours, cancellation and repeat-customer rates. Payment/expense reporting uses their ledger dates; booking status/balance counts use booking dates. Tax collected is informational (allocated by each stored booking's tax/total). Net profit = receipts − refunds − nonvoid expenses; never deduct sales tax.

GET /admin/reports/export?type=bookings|payments|refunds|expenses|summary|revenue|venues|sports produces CSV attachment, optional range/groupBy; formula-like user text is escaped. Report range defaults to current month to date and is capped at five years.

## Phase 8: seed and full verification

Run `npm run seed` to initialize the one Admin and singleton defaults without sample data. For an isolated development/test database, `npm run seed -- --sample` additionally creates three example sports, services, three playable venues and rental items. Repeat runs retain existing records and do not reset admin credentials; sample mode is rejected in production. Never run sample mode against your real business data.

`npm run lint` and `npm test` run Jest/Supertest with real disposable MongoDB replica sets, including a server-entry-point and seed smoke test. If MongoDB binary download is unavailable locally, run the same GitHub Actions checks or set MONGOMS_SYSTEM_BINARY to a compatible installed binary. Set live Atlas URI, secure random JWT secret, origin and admin credentials privately in .env; optionally configure Cloudinary. Production deployment requires HTTPS and a same-site frontend/API (or reverse proxy) for cookies. Do not commit credentials.

The frontend should use this /api/v1 contract with credentials: include on admin requests and no guest signup. Currency is PKR whole rupees and date/workflow logic uses Asia/Karachi. No live business database is modified by the automated test suites.
