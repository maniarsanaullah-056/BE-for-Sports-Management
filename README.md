# Sports Management SaaS API

First module: Node.js, Express, Mongoose connection and health checks. This branch deliberately excludes authentication, tenant operations, venues, booking and payment modules; each goes in a separate review branch. No payment gateway is planned.

## Run locally

1. Use Node.js 22 or newer and run `npm ci`.
2. Copy `.env.example` to `.env`; set `MONGODB_URI` to the Sports Management database connection. Keep this file private. Use an isolated database, not another project's database.
3. Run `npm run dev`. Verify `GET http://127.0.0.1:5100/api/health`. `/api/health/live` checks the HTTP process without a DB check.
4. Run `npm test`. The health tests inject a database check; they do not need a database or write any records.

Use a MongoDB replica set or Atlas before implementing transactional slot claims. Later branches will add schemas and indexes; connecting and pinging alone does not create a database or collections.
