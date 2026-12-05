# Public `/admin` decoy update

The public `https://mmluxe.co.ke/admin` path now serves a standalone, fictional M&M Luxe House dashboard. The page is intended as a harmless visual hoax for unsolicited visitors.

## Isolation
- `frontend/admin.html`, `frontend/css/admin-hoax.css`, and `frontend/js/admin-hoax.js` are the only files used by the decoy UI.
- `backend/server.js` explicitly maps `/admin` and `/admin/` to that static page.
- The page uses fictional order, customer, product, stock, sales, and activity data.
- The decoy has no login form and never asks for or stores credentials.
- It does not call the production API, access MongoDB, read customer records, or send telemetry. Its Content Security Policy sets `connect-src 'none'` and `form-action 'none'`.
- The previous public token-based delivery-admin script was removed from the storefront frontend. Protected `/api/admin/*` routes remain protected and unchanged.
- The separate genuine Admin source under `mm-luxe-admin/` is unchanged. Do not deploy this change to that separate Admin service or change its URL.

## Deployment
Deploy the updated Backend + Storefront service using the usual project deployment process. No environment variables, DNS records, or genuine Admin hosting changes are required. After deployment, verify `https://mmluxe.co.ke/admin` loads the new dashboard and that `https://api.mmluxe.co.ke/api/admin/...` still requires its normal authentication.

## Verification performed
- JavaScript syntax check passed for `frontend/js/admin-hoax.js`.
- JavaScript syntax check passed for `backend/server.js`.
- Static isolation checks confirm the decoy entry point and script contain no `fetch`, XHR, production API URL, credential storage, or `/api/` request code.
- This is a source-level check; it has not been live-tested against Render or the production domain.
