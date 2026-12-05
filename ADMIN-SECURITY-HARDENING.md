# Administrator authentication hardening

This update hardens the single-shop administrator sign-in and session flow without changing the Admin interface or requiring new environment variables.

## Changes

- Replaced the process-local login-attempt map with MongoDB-backed counters. Counters are atomic, shared across backend instances, and expire through a TTL index.
- Failed sign-ins are limited to 8 attempts per account/IP pair and 30 attempts per IP in a fixed 15-minute window. Successful sign-ins do not increment the counters; a successful sign-in clears that account/IP failure bucket.
- Rate-limit keys contain SHA-256 digests rather than raw email addresses or IP addresses.
- Added a 30-minute idle-session timeout while retaining the existing 12-hour absolute session expiry.
- Session activity is refreshed by authenticated API requests. Expired idle sessions are deleted and rejected; the Admin client already handles HTTP 401 by clearing the session and returning to sign-in.
- Configured Express to trust one reverse-proxy hop so the client IP used for throttling is derived correctly behind Render's proxy.
- Added `no-store` response headers to authentication endpoints.
- Fixed the existing generic rate-limit middleware dependency by exporting `consumeRateLimit` from the cache service.
- Rejects administrator login passwords longer than the supported 256-character maximum before running scrypt.

## Deployment notes

- No new Render environment variables are required.
- The backend explicitly initializes the `AdminLoginAttempt` model indexes during database startup. The MongoDB user must have normal collection and index permissions.
- Deploy the backend changes together. Do not deploy only the frontend.
- Existing administrator sessions remain valid until their 12-hour expiry or until they have been idle for 30 minutes. Users may be asked to sign in again after deployment if their last activity was more than 30 minutes earlier.

## Verification

- All backend JavaScript files passed `node --check`.
- The isolated login-window, opaque-key, and idle-session tests passed (3/3).
- The full backend test suite was not run because this working environment does not have the project's runtime dependencies installed (`mongoose` and `redis`). Run `npm ci` and `npm test` in the backend directory before production deployment.
