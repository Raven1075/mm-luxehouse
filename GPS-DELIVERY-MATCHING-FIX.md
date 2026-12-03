# M&M Luxe House — GPS delivery-area matching fix

This update improves the existing GPS matching flow without changing approved delivery fees, payment rules, or parcel-delivery policy.

## What changed

- Reverse-geocoded address matching now recognizes additional OpenStreetMap locality fields, including `residential` and `hamlet`.
- Address labels that include administrative suffixes (for example, `Kilimani Ward`) are surfaced as customer-selectable suggestions instead of being rejected as no match.
- Exact matches still take priority, with more specific locality fields checked before city/county fields.
- Broad labels such as `Nairobi` and `Nairobi County` are not treated as a specific delivery neighbourhood.
- If reverse geocoding does not produce an exact match, verified delivery-area coordinates are checked.
- If the customer is outside the strict automatic-match radius but within 15 km of a verified delivery area, the nearest verified areas are offered for customer confirmation. They are not silently auto-selected.
- Unverified or missing coordinates are never used for distance matching.
- Nominatim reverse geocoding requests use zoom 18 for more detailed address data, retain the existing request queue/rate limit/cache, and identify the M&M Luxe House site rather than a Render hostname.
- Existing checkout UI already supports the `ambiguous` response and displays selectable area buttons; no checkout redesign is required.

## Files changed

- `backend/services/deliveryGeocoder.js`
- `backend/tests/deliveryGeocoder.test.js`

## Deployment

Deploy the updated backend directory to the existing Render service. The Cloudflare storefront does not need a redeployment for this backend-only change unless you have made separate local storefront edits.

Keep the existing Render environment variables and delivery settings. No database migration or delivery-location reseeding is required.

## Verification

Run from `backend/`:

```bash
node --test tests/deliveryGeocoder.test.js
```

The focused GPS geocoder suite contains 14 passing tests in the prepared package.

The broader test suite was also attempted in the preparation environment, but tests requiring installed backend dependencies (`mongoose` and `redis`) could not run because `node_modules` was not present in that environment. This is not a reported application failure; run the full suite after installing the backend dependencies in your deployment/dev environment.

## Important safety behaviour

- A fuzzy/nearby suggestion is never treated as a confirmed delivery location until the customer selects it.
- Fees continue to come from the existing delivery-location records and current settings.
- Parcel destinations remain parcel destinations; excluded areas remain manual-review destinations.
- Only coordinates marked `coordinatesVerified: true` can be used for coordinate-distance matching.
