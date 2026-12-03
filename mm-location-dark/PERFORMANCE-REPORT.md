# MM Luxe House — Mobile Performance Upgrade

## Delivered changes

- Created optimized WebP variants for the storefront hero, logos, favicon, and all 63 bundled product images. The original JPEG/PNG files remain in place as fallbacks.
- Aggregate source image payload across the storefront image assets and bundled product photos: **11.39 MB**. Corresponding WebP variants: **4.86 MB** (**57.3% smaller**). Actual transfer savings depend on browser WebP support and which images a visitor views.
- Added Express content negotiation to serve WebP variants to supporting browsers while preserving original-image fallback behavior.
- Added Brotli-precompressed CSS/JavaScript sidecars and automatic delivery to browsers advertising Brotli support.
- Added long-lived immutable caching for UUID product uploads, one-day image caching, one-hour CSS/JavaScript caching with stale-while-revalidate, and HTML revalidation.
- Added a compact homepage catalogue response: up to two preview images per product and no detail-only descriptions/videos; shop, product-detail, and checkout pages still request the full product data.
- Added Redis-backed catalogue caching with a bounded in-process fallback when Redis is not configured or unavailable. Product, category, brand, inventory, and checkout stock changes invalidate the appropriate cached catalogue data.
- New admin product image uploads are resized to a maximum 1440px edge and converted to WebP in the browser when the result is smaller. Existing uploaded files and external HTTPS image URLs remain supported.
- Reduced decorative watch animation work from continuous animation-frame updates to one update per second, prevented product-image hover cycling from starting on touch devices, and preserved saved cart contents while the compact homepage catalogue loads.
- Added below-the-fold content rendering hints and reduced-motion handling without changing the existing brand tokens or theme colors.
- Prioritized the hero and product-detail lead images.

## Tests performed

- Backend test suite: **34 passed, 0 failed**.
- Admin UI test suite: **2 passed, 14 skipped, 0 failed**. The skipped tests require a configured live admin API and test credentials.
- JavaScript syntax checks: passed across frontend, admin, and backend JavaScript files.
- CSS brace/string balance checks: passed.
- Asset reference checks: passed.
- HTTP smoke test: server started; health endpoint responded; WebP negotiation returned `image/webp`; Brotli negotiation returned `Content-Encoding: br`; static caching headers were present.

## Production notes

- No database migration is required.
- `REDIS_URL` is optional for a single server. Configure Redis for multi-instance deployments so cache invalidation is shared between instances.
- Platform-level gzip/Brotli compression for dynamic API JSON and HTML is still recommended if your hosting platform provides it.
- A live Lighthouse/PageSpeed score was not measured because no production URL or live Atlas connection was supplied. Run PageSpeed Insights against the deployed site on mobile after deployment.
- The archive intentionally excludes `.env`, credentials, and `node_modules`. Use `backend/.env.example` to configure your deployment.
