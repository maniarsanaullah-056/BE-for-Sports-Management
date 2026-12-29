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

Phase 2 onward requires approval to continue. This branch intentionally exposes only the Phase 1 endpoints.
