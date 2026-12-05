# Production custom API domain deployment

This release changes production browser traffic to the branded API hostname. It does not create DNS records or attach the custom domain to Render automatically.

## Domain roles

- `https://mmluxe.co.ke` — Cloudflare-hosted storefront.
- `https://api.mmluxe.co.ke` — custom domain for the existing Render backend service.
- Admin static-site URL — separate host; its browser requests go to `https://api.mmluxe.co.ke`.

## 1. Attach the API domain to Render

1. Open the existing Render **backend web service**.
2. Open **Settings → Custom Domains** and add `api.mmluxe.co.ke`.
3. Copy the exact DNS record name and target/value Render provides.

## 2. Add the DNS record in Cloudflare

1. Open the `mmluxe.co.ke` zone in Cloudflare → **DNS → Records**.
2. Add the record using the exact type, name and target supplied by Render for `api.mmluxe.co.ke`.
3. Follow Render's current instructions for proxy status while domain verification and TLS provisioning complete.
4. Wait until Render reports the custom domain as verified and its TLS certificate as active.

Do not point the root `mmluxe.co.ke` record to Render: the root domain remains attached to the Cloudflare storefront.

## 3. Configure the Render environment

Set these variables on the backend service:

- `STOREFRONT_BASE_URL=https://mmluxe.co.ke`
- `ADMIN_ORIGINS=https://mmluxe.co.ke,https://www.mmluxe.co.ke,https://YOUR-ACTUAL-ADMIN-HOST`

Replace `https://YOUR-ACTUAL-ADMIN-HOST` with the exact origin where the separate admin app is deployed. If the storefront is not served from `www.mmluxe.co.ke`, that origin may be omitted. Keep any other trusted origins already required by your deployment. Do not add paths, wildcards, or the API destination to `ADMIN_ORIGINS`.

Save the environment changes and allow Render to redeploy.

## 4. Deploy the files

- Deploy the contents of `frontend/` to the existing Cloudflare Pages project.
- Deploy the updated backend files to the existing Render service.
- Deploy the contents of `mm-luxe-admin/` to the existing admin static host.

The storefront and admin configurations in this archive use `https://api.mmluxe.co.ke` in production. The admin's customer-facing storefront links use `https://mmluxe.co.ke`.

## 5. Verify

1. Open `https://api.mmluxe.co.ke/api/health`. It should return the backend health JSON and report the database as connected.
2. Open `https://api.mmluxe.co.ke/api/catalogue`. It should return the catalogue JSON.
3. Open `https://mmluxe.co.ke` in a private/incognito browser window and verify products and brand collections load.
4. Test delivery locations, GPS matching, and a test order flow.
5. Open the admin app, sign in, and test products, image library, orders, inventory, delivery settings and reports.
6. In browser developer tools → Network, confirm API requests go to `https://api.mmluxe.co.ke`, not the Render-generated hostname.

If the browser reports a CORS error, check that the exact storefront/admin page origin is included in Render's `ADMIN_ORIGINS`. The origin is the page making the request, not the API hostname.
