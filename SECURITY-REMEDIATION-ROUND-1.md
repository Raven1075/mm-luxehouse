# M&M Luxe House — Security Remediation Round 1

Date: 5 December 2026

## Changes applied

### 1. Product-detail stored XSS hardening
- Escaped database-controlled product names, category, SKU, colour labels, selected variant labels, variant data attributes, and WhatsApp action URLs before rendering HTML.
- Added a media URL validator for product images and videos. Only HTTP(S) URLs are accepted; script and other non-web protocols are rejected.
- Filtered invalid product image URLs before building the product gallery.
- Product descriptions and feature lists continue to use the existing escaped formatting path.

### 2. Shared rate limiting
- Added a reusable rate-limit middleware.
- Uses Redis atomic increment/expiry when Redis is connected.
- Uses a bounded, expiring in-process fallback when Redis is unavailable.
- Admin login: 8 requests per 15 minutes per client IP.
- Order creation: 12 requests per 10 minutes per client IP.
- Public order tracking: reduced from 600 to 30 requests per 10 minutes per client IP.
- GPS delivery matching: 20 requests per 10 minutes per client IP.
- Added `RateLimit-Limit`, `RateLimit-Remaining`, and `Retry-After` response headers.
- Limiter errors fail closed with HTTP 503 rather than silently allowing requests.

### 3. Backend response security headers
- Added `X-Content-Type-Options: nosniff`.
- Added `X-Frame-Options: DENY`.
- Added `Referrer-Policy: strict-origin-when-cross-origin`.
- Added a restrictive Permissions Policy while preserving storefront geolocation.
- Added HSTS on HTTPS requests.
- Disabled Express `X-Powered-By` remains in place.
- Configured one trusted reverse-proxy hop for Render so client IP and HTTPS detection work behind Render's ingress proxy.

### 4. Mongoose lockfile consistency
- The backend package manifest already specifies Mongoose `^9.13.2`.
- Updated the backend lockfile from Mongoose 9.12.1 to 9.13.2 and synchronized its MongoDB driver dependency versions with the updated root lockfile.
- The previous `audit-report.json` is stale: it describes the old 9.12.1 lock state and must not be used to assess this remediated package set.

## Verification performed

- `node --check` passed for all modified JavaScript files.
- All four package manifests/lockfiles parse as valid JSON.
- `npm ci --dry-run --ignore-scripts --offline --no-audit --no-fund` completed successfully for the backend lockfile and resolved Mongoose 9.13.2.
- A real dependency installation and automated test run could not be completed because the local npm cache does not contain all required package tarballs and registry access timed out.

## Remaining work

- Run a fresh `npm ci`, `npm test`, and `npm audit` in the connected build/deployment environment.
- Complete focused authorization and shop-isolation tests against MongoDB test data.
- Verify payment provider callbacks and payment-state transitions.
- Review upload MIME/signature validation and Cloudinary upload permissions.
- Build a Content Security Policy only after confirming the storefront's required inline scripts and third-party resource origins; an untested strict policy could break checkout, maps, media, or admin integrations.
- Verify Render's proxy topology before changing the trusted proxy hop count.

## Deployment note

Deploy this archive as a new build and verify the Render environment variables remain configured in Render. No production secrets were changed by this remediation.
