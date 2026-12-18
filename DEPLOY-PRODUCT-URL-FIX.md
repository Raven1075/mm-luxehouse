# M&M Luxe House — product URL routing fix

## What this fixes

Cloudflare Workers Static Assets defaults to automatic clean-URL HTML handling. That behavior can issue a 307 redirect from `/product.html` to `/product`, which breaks the product page when the browser needs to retain `/products/<slug>`.

The fix sets `assets.html_handling` to `none` and has the Worker internally serve `product.html` for readable product URLs. Human visitors keep `/products/<slug>` in the address bar. Social crawlers are forwarded to the existing Render API product-preview route.

## Deploy

This project is configured for the existing Cloudflare deployment arrangement:

- Project/Worker: `mm-luxehouse`
- Production branch: `production`
- Root directory: `frontend`
- Build command: leave empty
- Deploy command: `npx wrangler deploy`

Replace the repository contents with this archive's project contents, commit and push to `production`, then wait for Cloudflare to report a successful deployment. Do not change the backend or Admin deployment.

## Verify after deployment

Run in PowerShell:

```powershell
curl.exe -sS -D - -o NUL "https://mmluxe.co.ke/product.html?test=456"
curl.exe -sS -D - -o NUL "https://mmluxe.co.ke/products/lattafa-luxury-arabic-perfume-gift-set-5-pieces"
```

Both should return `HTTP/1.1 200 OK` (or `200`), not a `307` with `Location: /product`. The second request should return the product-detail HTML while the browser address remains `/products/<slug>`.

Then open a product URL in a browser and confirm the address bar still shows `/products/<slug>` and the product details load.

## Scope

This changes only the frontend Worker entry point and Wrangler static-asset configuration. The existing API, catalogue, checkout, order handling, and Admin source are retained unchanged from the supplied diagnostic archive.
