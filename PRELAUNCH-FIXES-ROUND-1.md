# M&M Luxe House — Prelaunch fixes, round 1

## Completed in source

### 1. Image library sorting is now server-side
- Added API sorting options: `az`, `za`, `newest`, and `oldest`.
- Sorting happens in MongoDB before pagination, using case-insensitive English collation with numeric ordering and a stable `_id` tie-breaker.
- The Add Product image picker now defaults to Name: A–Z and requests every page in the selected sort order. Changing sort reloads the full result set; existing selections remain retained.
- The standalone Admin Image Library now also defaults to A–Z and offers A–Z, Z–A, newest, and oldest sorting.
- Search remains server-side and pagination reflects the complete filtered result set.

### 2. Admin API CORS now fails closed
- Removed the permissive behavior that allowed any browser origin when `ADMIN_ORIGINS` was empty.
- Browser requests from cross-origins are now allowed only when the exact origin is listed in `ADMIN_ORIGINS`.
- Multiple origins can be comma-separated. Wildcards are not accepted.
- Same-origin requests and non-browser clients do not need a CORS entry.
- If the variable is empty, cross-origin browser Admin requests are blocked and the backend logs a warning.

Before deploying the backend, set Render's `ADMIN_ORIGINS` environment variable to the exact origin of the deployed Admin static site, e.g. `https://your-admin-site.onrender.com`. Do not include a path. For local Admin development, use `http://localhost:5173`.

## Validation performed
- `node --check` passed for every JavaScript file under `backend`, `frontend/js`, and `mm-luxe-admin/js`.
- All existing Brotli sidecars were compared with their source files; stale sidecars were rebuilt and the final comparison passed.
- ZIP integrity passed.
- The backend test suite was attempted: 38 of 44 tests passed; 6 could not complete because this environment did not have `mongoose` and `redis` installed. Dependency installation timed out. No live MongoDB, Render, Cloudinary, or browser integration test was performed.

## Still pending for prelaunch
- Confirm the Admin static-site origin and configure `ADMIN_ORIGINS` in Render.
- Run full backend and Admin test suites in an environment with dependencies installed.
- Verify the live product catalogue, prices, variants, images, and stock against MongoDB.
- Add and verify delivery coordinates before enabling GPS matching; it remains off by default.
- Complete legal operator/business identity and privacy contact details; do not publish guessed information.
- Perform real checkout, order management, mobile, desktop, and deployment smoke tests.
- M-Pesa and Resend remain intentionally deferred until the business has a domain.
