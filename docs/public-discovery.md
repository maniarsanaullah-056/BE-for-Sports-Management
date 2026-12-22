# Public venue discovery

`GET /api/public/discovery?q=Clifton&type=indoor&cursor=...` does not need a tenant slug. All parameters are optional. `q` is a case-insensitive literal match on venue name, address or area (up to 100 characters), and `type` is `indoor`, `outdoor` or `ground`. This endpoint is IP rate-limited.

Results are sorted by venue ID, at most 20 venues per page and 30 active spaces per venue. Use the response's `nextCursor` with the same filters (null means no next page). Type filters select venues with a matching court without excluding other court types from the returned venue. The venue's `spaceCounts` includes exact active counts for all types regardless of the summary cap. Both IDs and slugs are public routing identifiers. The directory only shows explicitly listed venues with active businesses and an active matching space. Tenant URLs remain accessible as before irrespective of directory listing.

Owners can edit `area`, `facilities` and `directoryListed` through the existing scoped venue endpoints. Fields omitted from older clients are preserved. Existing venues remain unlisted until an owner opts in; listing publishes their configured venue address, parking details, photos, public facilities, and matching court details.
