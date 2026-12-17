# M&M Luxe House — storefront
malcomm
## Production API domain
The Cloudflare storefront loads `frontend/js/config.js` before the application scripts. In production it sends catalogue, search, GPS matching, delivery-location, and order requests to `https://api.mmluxe.co.ke`; local development automatically uses port 3000. Product image paths are also resolved against the API host. The separate Admin app uses the same API host, while its customer-facing links point to `https://mmluxe.co.ke`.


### Cloudflare Pages: readable product URL routing

The `frontend/_redirects` file internally rewrites `/products/*` requests to `/product.html` with status `200`. Configure the Cloudflare Pages build output directory as `frontend` so `_redirects` is published at the site root. `product.html` includes a root base URL so its CSS, scripts, and images continue loading correctly when opened at a nested `/products/<slug>` address. This is required for direct links, refreshes, and shared product URLs.

## Run it
1. Install Node.js 18+ and MongoDB (local, or an Atlas URI).
2. `npm install`
3. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI`. Configure the bootstrap administrator values before running the one-time administrator bootstrap command.
4. `npm start`, then open `http://localhost:3000`.

On first start the server seeds the approved delivery list into MongoDB (`npm run seed` does the same on demand). Seeding only adds missing locations and never overwrites admin edits.
Opening `frontend/index.html` directly still browses the catalogue, but checkout needs the server and database.

## Checkout
- `frontend/checkout.html`, `js/checkout.js`, `css/checkout.css`. The cart drawer has a **Checkout** button; WhatsApp ordering remains as the secondary option.
- Prices and delivery fees are recalculated on the server (`backend/services/orderBuilder.js`) from `frontend/js/products.js` and the database. The browser's figures are never trusted.
- Delivery list and fees: `backend/data/deliveryLocations.js` (seed) and the `DeliveryLocation` collection (live, editable).
- Nairobi direct delivery: pay on delivery or M-Pesa. Parcel/courier destinations are charged a flat KSh 300 (editable under Settings in the admin page) and must pay by M-Pesa in advance. Excluded areas (Gatundu, Mavoko, Ndenderu) and unlisted addresses: M-Pesa only, with the fee "to be confirmed".
- Receipts print from the confirmation screen (`Print receipt`).

## Administrator bootstrap
Administrator accounts use individual credentials and short-lived, revocable bearer sessions. There is no public registration. Before the separate admin application is deployed, create the first account once with `npm run bootstrap:admin` after setting `MONGODB_URI`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD` (12+ characters). The command never overwrites an existing account. Remove the bootstrap password from the environment immediately afterwards.

The former shared `ADMIN_TOKEN` admin page is no longer a supported sign-in method. The protected admin API exposes `POST /api/admin/auth/login`, `POST /api/admin/auth/logout`, and `GET /api/admin/auth/me`; authenticated administrator management lives at `/api/admin/users`.

### Production domains and API CORS
- Storefront: `https://mmluxe.co.ke` (Cloudflare Pages).
- Backend API: `https://api.mmluxe.co.ke` (custom domain attached to the existing Render web service).
- Admin: the separately deployed static admin application. Its API base is `https://api.mmluxe.co.ke`; its storefront links use `https://mmluxe.co.ke`.

Configure `api.mmluxe.co.ke` as a custom domain on the existing Render backend service, then create the DNS record at Cloudflare using the exact target Render displays. Keep the Render-generated hostname as the underlying service address only; production browser code must use `https://api.mmluxe.co.ke`.

Set `STOREFRONT_BASE_URL=https://mmluxe.co.ke` on Render so product share previews use the Cloudflare storefront URL. The backend grants browser CORS access only to exact origins listed in `ADMIN_ORIGINS` (comma-separated origins, scheme and host only; no path and no wildcard). On Render, set it to include `https://mmluxe.co.ke`, `https://www.mmluxe.co.ke` if that hostname is used, and the exact deployed Admin origin (for example, `https://admin.example.com`). Keep `http://localhost:5173` only if local admin development needs it. Do not put the API hostname in this variable: it is the destination, not the browser origin. Same-origin/non-browser requests do not require a CORS entry. An unlisted browser origin receives HTTP 403.

## Catalogue migration
Products and categories are now backed by MongoDB. Run `npm run migrate:catalogue` once with `MONGODB_URI` configured to import the approved static catalogue. The import only adds missing records; it does not overwrite database edits. Until that explicit import has completed, the existing static catalogue remains a storefront and checkout fallback.

## Order management API
Authenticated administrators can use `/api/admin/orders` to search and paginate orders, filter by order or payment status, update an order through `new`, `confirmed`, `processing`, `dispatched`, `delivered`, or `cancelled`, and add internal notes. Status updates and notes are recorded in the administrative audit log. Delivered and cancelled orders are terminal states.

## Inventory and customers
Set a product stock quantity through `/api/admin/inventory` to enable checkout-time stock reservation; a blank quantity leaves the product untracked. Every manual inventory adjustment requires a reason and has its own adjustment record and audit entry. New checkout orders create or update a customer profile automatically. Run `npm run backfill:customers` once to attach existing orders to customer profiles; it only links orders that are not already linked.

## GPS matching (off by default)
Reference coordinates are empty on purpose. To turn matching on: add latitude/longitude for a location in the admin page, tick **Verified**, then enable **Match GPS to delivery areas** in Settings. Until then, "Use my location" still saves the customer's coordinates with the order but asks them to pick their area. Matching uses distance to verified points within a radius, never text similarity, and asks the customer to choose when two nearby areas have different fees.

## Tests
`npm test` covers the delivery fees and overrides, payment rules, order pricing and GPS matching.

## Not yet connected
- M-Pesa (Daraja): orders are saved with payment status "awaiting M-Pesa payment" and the confirmation tells the customer you will send payment details. No STK push or callback exists yet. Keep Daraja credentials in `.env` only.
- If the server can't be reached, area search falls back to `frontend/js/delivery-fallback.js` (display only; orders are disabled). Regenerate it with `npm run build:fallback` after editing the seed list.
- Catalogue items and prices in `frontend/js/products.js` are placeholders.

## Performance and mobile delivery
- Existing product uploads and storefront logos/hero art have optimized WebP siblings; Express serves WebP when supported and retains the original JPEG/PNG fallback.
- New admin product uploads are resized to a maximum 1440px edge and converted to WebP in the browser when the result is smaller. Original selected files remain unchanged locally.
- Express serves versioned product uploads with long-lived immutable caching, images with one-day caching, CSS/JavaScript with one-hour caching plus stale-while-revalidate, and HTML with revalidation. CSS/JS Brotli sidecars are served automatically when present.
- The homepage requests a compact catalogue payload (two preview images per product and no product descriptions/videos); product detail, shop, and checkout pages continue to request the complete data.
- The public catalogue uses Redis when configured and an in-process TTL cache otherwise. Successful product, category, brand, and inventory changes—including checkout stock reservations—invalidate both catalogue caches.
- For a multi-instance deployment, configure Redis so catalogue cache invalidation is shared across server instances. Enable platform-level Brotli/gzip for API JSON and HTML responses where supported.
- The decorative live watch updates once per second instead of continuously repainting at animation-frame frequency.


## Legal pages and checkout consent
- `frontend/legal.html` contains the customer-facing privacy notice, terms and conditions, shipping/delivery policy, returns/refunds policy, cookie/storage notice, and contact/business information. Footer links expose these policies across the storefront.
- Checkout requires explicit acceptance of the Terms & Conditions and acknowledgement of the Privacy Policy. The API independently validates this acceptance and records the policy version and timestamp on each order.
- Before public launch, replace/complete the business identity details in `frontend/legal.html`: legal operator name/status, company or business registration number where applicable, address for service, and a dedicated privacy/contact email. Confirm actual data processors, international data transfers, retention schedule, ODPC registration status, and final return/refund practice with a Kenyan advocate.
- The legal copy is a project-specific starting draft, not legal advice or a compliance certification.

## Image library sorting and search
The image API supports server-side `az`, `za`, `newest`, and `oldest` sorting. Sorting is applied before pagination, so A–Z order and search cover the complete MongoDB-backed result set rather than only the images currently loaded in the browser. The Add Product image picker and Image Library now default to A–Z; changing the sort reloads the pages in the selected order while the product picker retains selections.

## Reusable product image library

The admin dashboard now includes an **Image library** page. Configure these variables on the backend service (for example, Render → Environment) before uploading images:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

Uploads are stored in Cloudinary and their secure URLs and metadata are saved in MongoDB. Product creation/editing can select saved library images; newly uploaded product photos are also added to the library automatically. Images referenced by a product cannot be deleted from the library until they are removed from that product. Keep the Cloudinary API secret only in backend environment variables; never add it to frontend files or commit it.

### Cloudinary image library

Cloudinary stores the original image/video files. MongoDB Atlas stores the searchable library records (secure URL, public ID, resource type, dimensions and file metadata), and the admin gallery reads those records from MongoDB.

Configure Cloudinary on the Render backend service using either `CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME` or all three variables `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`. Do not put the API secret in the admin frontend.

After deployment, the backend performs an initial Cloudinary-to-MongoDB sync when MongoDB connects, then repeats the sync every 20 minutes. Administrators can also use **Sync Cloudinary library** in the Image Library. The sync searches all Cloudinary folders and upserts records by shop and public ID to avoid duplicates. Admin uploads go to Cloudinary first and then save the returned secure URL and metadata in MongoDB.

The authenticated diagnostic endpoint is `GET /api/admin/images/status`; it reports whether Cloudinary credentials are available and whether MongoDB is connected without exposing credentials.


## Recent storefront update

- Removed Paystack from new checkout payment options and server-side payment eligibility. Customers can use M-Pesa, and Pay on Delivery where the delivery zone allows it. Existing historical Paystack orders remain readable in admin and can still be reconciled through legacy records.
- Increased key storefront typography on desktop screens (1024px and wider).
- Restyled collection navigation links such as View All Timepieces, Explore All Scents and View All into prominent filled call-to-action buttons.

### Render / MongoDB connection recovery

The backend now uses the platform DNS resolver (important for MongoDB Atlas SRV records) and retries the initial MongoDB connection every five seconds instead of remaining permanently unavailable after one failed startup attempt. Check `GET /api/health`: `database` must be `connected` and `cloudinary` must be `configured` before running an image-library sync.

The admin Content Security Policy is delivered as an HTTP response header by Vercel. The `frame-ancestors` directive is intentionally not placed in a `<meta>` policy because browsers ignore it there.

## Latest storefront update (25 November 2026)

- Shop by Collection is generated from every active category that has products. Each category uses a stable representative product image and an independent responsive card linked to its catalogue category.
- Mobile homepage product sections use horizontal touch carousels with scroll snapping and a visible next-card preview; desktop product grids remain unchanged.
- Admin product image selection follows the image API pagination metadata through the complete library, supports library-wide search, and retains selections across searches while enforcing the 15-image product limit.
- Desktop typography and collection navigation buttons are larger and more prominent.
- Paystack checkout, verification, and webhook endpoints are removed. Historical Paystack orders remain readable in admin reports and receipts.
- Storefront asset URLs have a new version token to force updated CSS and JavaScript to load after deployment.


## Button sizing refinement

- Reduced desktop collection and hero CTA buttons to a more balanced size while retaining high contrast, clear hierarchy, and hover feedback.
- Updated the storefront stylesheet version token to refresh browser/CDN caches.

## Paystack M-Pesa checkout

The storefront supports Paystack M-Pesa STK Push for known delivery areas with a confirmed fee. Configure the backend environment and webhook using [PAYSTACK-MPESA-SETUP.md](PAYSTACK-MPESA-SETUP.md). Keep `PAYSTACK_ENABLED=false` until test-mode transactions, webhook verification, and the M-Pesa settlement account have been checked.

## Storefront API access (CORS)
The backend allows browser requests from the configured public storefront origin. Set `STOREFRONT_BASE_URL=https://mmluxe.co.ke` (the default) and, if additional storefront hostnames are used, list them comma-separated in `STOREFRONT_ORIGINS`. Keep `ADMIN_ORIGINS` for the separate Admin app. Directly opening the API URL in a browser does not test CORS; the storefront fetch sends an `Origin` header.
