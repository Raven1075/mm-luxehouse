# Mobile storefront performance update

Prepared 18 December 2026 from the supplied production ZIP and the Lighthouse mobile findings.

## Changes
- Switched the homepage hero watch to the existing 960px WebP asset and updated its preload, removing the 726 KB PNG from the initial page request.
- Switched the header/footer theme logos to the existing small WebP assets (including the dark-mode logo).
- Added preconnect hints for the API and Cloudinary origins.
- Changed Google Fonts to a non-render-blocking stylesheet load while retaining the existing font families and `display=swap`.
- Added `f_auto,q_auto,w_640,c_limit` transformations to eligible unsigned Cloudinary product/collection-card image URLs; non-Cloudinary, signed, and query-string URLs are left unchanged.
- Deferred the footer Google Maps iframe until it approaches the viewport. The map link remains available without loading the embed immediately.
- Delayed the non-critical brand catalogue request until after the home catalogue renders (with a timeout fallback).
- Raised fetch priority for the compact homepage catalogue request.
- Removed `content-visibility:auto` from the mobile hero image so it is not deferred as an off-screen rendering optimization.

## Intentionally unchanged
- Product URLs, Worker routing, checkout, M-Pesa, cart logic, delivery/GPS workflows, category separation, product image fit rules, and order/payment APIs.
- Backend code and Render deployment.

## Validation
- JavaScript syntax checks and HTML parsing passed.
- ZIP integrity check passed.
- No live Lighthouse retest or production deployment was performed in this environment. Re-run the same mobile Lighthouse test after deployment to measure actual gains.

## Remaining opportunities
- The Lighthouse report showed a 2.7s home catalogue API request. This update starts it at high fetch priority and preconnects the API, but does not change backend query/cache behaviour. If that request remains slow after deployment, inspect Render timing and database/cache hit rates.
- Local `/uploads/products/` images are not rewritten because those URLs are served by the API and should be optimized at the backend image pipeline or by ensuring WebP siblings are present and negotiated correctly.
