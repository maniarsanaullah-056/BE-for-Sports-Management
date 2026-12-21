# Manual ledger and platform operations

The app records money that already moved outside the app; it never charges, refunds or contacts a bank on its own. Amounts are integer minor units.

- `GET /api/workspace/bookings/:id/payments`: owner-only; use `limit` (1–100, default 50) and the previous response's `nextCursor` as `after`. Totals apply to the full ledger, not the page.
- `POST /api/workspace/bookings/:id/payments`: send a unique `Idempotency-Key`. `paidAt` is an optional ISO date-time; it defaults to the recording time. The response also returns `recordedEntry`. Refunds require a reason and are allocated against available prior receipts in posting order. Allocations are computed and written under the booking's transaction lock. Old receipts without dates display their creation time; old refunds without allocations still consume prior receipt balances.
- `GET /api/workspace/overview/collections`: owner-only; optional ISO `from` and `to` define an inclusive-start, exclusive-end window of at most 31 days. Default is the current UTC day. Results separate currencies and payment methods; no totals mix currencies.
- `GET /api/platform/businesses/:id`: Super Admin only. Gives one client's venue metadata and counts by booking status without customer records. Audits the access.
- `PUT /api/platform/businesses/:id/status`: Super Admin only; send `{"status":"active"}` or `{"status":"suspended"}`. Actual status changes revoke owner sessions, advance the credential version used by auth, and write a tenant-scoped audit event in the same transaction. Repeating the same status is a no-op. Production access also requires the auth/MFA hardening branch.

MongoDB must support transactions. The primary workflow remains tenant-scoped and does not require a migration of existing ledger rows. Do not use a production URI for integration tests.
