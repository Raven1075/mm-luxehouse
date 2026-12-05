# M&M Luxe House — Admin

The private administration console for M&M Luxe House. It is a **separate, static application** (plain HTML, CSS and JavaScript, no build step, no runtime dependencies) that talks to the existing M&M Luxe House backend API. It never touches the database directly.

## What it does today
Sign-in with individual accounts · Dashboard · Orders (search, filters, status workflow, payment confirmation, notes, timeline) · Products (create, edit, archive, bulk actions) · Categories (reorder, hide, delete) · Inventory (stock levels, reasoned adjustments, full stock history) · Customers (profiles, spend, orders, internal notes) · Delivery (locations, zones, fees, pay-on-delivery, GPS coordinates, comparison with the approved list) · Settings (parcel fee, GPS matching, low-stock threshold) · Reports (sales over time, best sellers, customers, delivery, CSV exports) · Dashboard with period comparison · Team (roles and permissions) · Shops (super admins) · Audit log · Account and password change · light and dark mode · phone, tablet and desktop layouts.
The interface is feature-complete for the planned scope; remaining work is final polish and deployment.

## Run it locally
1. Start the backend (see its README) with `ADMIN_ORIGINS=http://localhost:5173` in its `.env`.
2. Set the API address in `js/config.js` (default `http://localhost:3000`).
3. `npm run dev` and open <http://localhost:5173>.

Create the first account once with the backend's `npm run bootstrap:admin`. There is no public registration.

## Deploy
Upload the folder to any static host (Vercel, Netlify, Cloudflare Pages, S3). `vercel.json` adds security headers.
1. The production `js/config.js` points `apiBase` to `https://api.mmluxe.co.ke` and `storefrontBase` to `https://mmluxe.co.ke`. Do not replace these with the Render-generated hostname.
2. Attach `api.mmluxe.co.ke` as a custom domain to the existing Render backend service and add the DNS target Render provides in Cloudflare.
3. On the backend, set `ADMIN_ORIGINS` to the exact deployed Admin origin plus the storefront origins that call the API, for example `https://mmluxe.co.ke,https://www.mmluxe.co.ke,https://admin.example.com`. Replace the admin example with the real deployed Admin origin; do not put the API domain in `ADMIN_ORIGINS`.
4. Keep the repository **private**.

## Security notes
- Signed in with a short-lived token held in `sessionStorage` (cleared when the tab closes or the session ends). The server checks every permission; hiding a menu item is only a convenience.
- Every piece of text is inserted as text, never as markup. A test fails the build if `innerHTML`, `eval` or inline styles are introduced. The page ships with a Content-Security-Policy.
- The Content-Security-Policy in `index.html` allows API calls to any `https:` address. For a locked-down deployment replace `connect-src` with your API address only.

## Tests
`npm test` runs end-to-end tests that drive the real interface (in jsdom) against a running backend:
```
MM_TEST_API=http://localhost:3000 MM_TEST_PASSWORD='…' \
MM_TEST_OWNER=super@admin MM_TEST_MANAGER=shopadmin@x MM_TEST_STAFF=staff@x npm test
```
Without those variables only the static source checks run. The accounts must exist; the staff account needs `orders:read`, `orders:manage` and `products:read` only.
