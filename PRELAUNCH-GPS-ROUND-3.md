# Pre-launch GPS update — Round 3

## What changed

- Checkout now labels the action **Detect my delivery area**. The customer still has to tap it and grant browser location permission.
- The backend uses a reverse-geocoding request to OpenStreetMap Nominatim to identify the nearest mapped neighbourhood/town, then matches that name against the existing approved delivery-area list and fees. No manual coordinates are required for this path.
- Matching is exact against the delivery-area names and aliases. It does not guess an unlisted area or invent a fee. If the lookup is unclear, unavailable, outside Kenya, or too inaccurate, the customer can search for a listed area or enter the address for manual confirmation.
- Customers can change an automatically suggested area before checkout.
- Existing manually verified map coordinates remain available as a secondary fallback if reverse geocoding cannot match.
- GPS matching is enabled by default for new setups. A one-time settings migration enables it for the existing store; an administrator can turn it off later.
- Reverse lookup requests are server-side, limited to at most one per second per running backend process, cached in memory for 24 hours, and protected by a 7-second timeout. The provider can be changed with `NOMINATIM_BASE_URL`; optional identifying headers can be set with `NOMINATIM_USER_AGENT` and `NOMINATIM_REFERER`.
- Checkout and the privacy policy disclose that GPS coordinates are sent to OpenStreetMap for the requested reverse lookup, and checkout displays OpenStreetMap attribution.

## Important limitations

OpenStreetMap reverse geocoding returns the closest suitable mapped object; it does not guarantee the exact address at the coordinate. Dense neighbourhoods can resolve to a nearby place. Customers are prompted to verify the suggested delivery area, and manual search/address entry remains available. See the [Nominatim reverse-geocoding documentation](https://nominatim.org/release-docs/latest/api/Reverse/) and [public-service usage policy](https://operations.osmfoundation.org/policies/nominatim/). The public service is capacity-limited and may change its policy or availability; the provider URL is configurable so it can be replaced without changing checkout code. Keep the Render backend at a single instance while using the public service so the per-process rate limiter remains aligned with its application-wide request limit.

## Deployment

1. Deploy the updated **Backend + Storefront** service. No MongoDB migration command or product data change is required. On startup, the existing settings collection receives a one-time GPS feature setting update.
2. Deploy the updated **Admin** static site so the GPS settings explanation matches the new flow.
3. In Admin → Settings, confirm **Automatically detect the customer’s delivery area** is enabled.
4. Test checkout on HTTPS from an Android phone with location permission allowed. Also test denying permission, an unlisted area, and manually changing the suggested area.

## Checks performed

- Added automated tests for matching neighbourhoods and towns to the approved delivery list, fee selection, unlisted-area fallback, provider response caching, and the same match being revalidated at order submission.
- JavaScript syntax checks passed.
- A live Render/browser/GPS-permission test and live Nominatim request were not performed in this build environment.
