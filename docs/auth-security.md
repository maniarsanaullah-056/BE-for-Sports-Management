# Backend authentication setup

## Production Super Admin MFA

The production API only issues Super Admin sessions after a correct password and
a six-digit authenticator code. It refuses old password-only Super Admin sessions.
Owner sign-in is unchanged. Use HTTPS and the configured application origin.

1. Provision the single Super Admin using the existing bootstrap procedure.
2. In a private admin session, generate a random 20-byte Base32 TOTP secret using
   the installed library: `node --input-type=module -e "import {generateSecret} from 'otplib'; console.log(generateSecret())"`.
   Run this in a private, non-recorded terminal. Do not paste the result in a
   chat, repository, ticket, log, or browser console.
3. Add the secret to the production API secret store as
   `SPORTS_SUPER_ADMIN_TOTP_SECRET` and register it in the Super Admin's
   authenticator app as a 6-digit, 30-second TOTP using SHA-1. Keep an offline
   recovery copy securely. Keep all API instances synchronized to UTC.
4. Restart the API. Send `otp` as a six-character string alongside `email`
   and `password` in the existing `POST /api/auth/login` request. Missing or
   invalid codes return `401` with `MFA_REQUIRED`; if the deployment has no
   usable configuration, a valid Super Admin password returns `403`.
   No cookie is issued for either response.

Each code time step is accepted once across API instances. Replacing the factor
in the API secret store invalidates existing MFA sessions once the restart takes
effect. Follow the same controlled provisioning flow for recovery. Unsetting the
secret in production does not disable the MFA requirement. If configured locally,
MFA is enforced for local Super Admins too.

## Owner password reset

An authenticated Super Admin who has verified the owner's identity through an
agreed private channel can issue a reset for an active workspace:
`POST /api/platform/businesses/:businessId/owner-password-reset` with no
payload. The response is a reset token and expiry; it must only be delivered to
the verified owner over that private channel. No email service is configured or
used. Another issuance replaces the previous token. It expires after 20 minutes
and is never logged by the API, stored in plaintext, or placed in a request URL.

The owner submits `{ token, password }` to
`POST /api/auth/password-reset/complete`. Success returns `204`; invalid,
expired, or consumed tokens receive the same `400` response. The replacement
password must be at least 12 characters. A successful reset invalidates existing
sessions (including one concurrently issued from stale credentials); the owner
signs in again. Issue a reset only for an existing owner who has set a password;
an unactivated account uses the invitation flow. This flow does not reset the
Super Admin account.

## Local verification

Use Node 22.13+ on the Node 22 line, or Node 24+, for ESLint. Run `npm ci`,
`npm run lint`, and `npm test`. Test without real accounts or
credentials. Use a disposable MongoDB replica set to verify transaction behavior
before production; never run destructive test cleanup against the configured app
database.
