# GPS delivery matching — database coordinate setup

## Why the checkout can still say it cannot match the location

The current delivery seed data intentionally contains `latitude: null`, `longitude: null`, and `coordinatesVerified: false` for every location. The GPS fallback only considers verified coordinates. As a result, if reverse geocoding returns only a broad label (for example `Nairobi`) or no useful neighbourhood, the backend has no coordinate references from which to produce nearby delivery-area suggestions.

The previous GPS code change alone could not fix this database prerequisite.

## What this update changes

- Reverse geocoding now requests OSM zoom level 18.
- The matcher splits OSM `display_name` into comma-separated address components. It can therefore recognise `Kilimani` within `Kilimani, Nairobi, Kenya` even when structured neighbourhood fields are missing.
- Adds a one-time geocoding utility at `backend/scripts/geocode-delivery-locations.js`.
- The utility queries active `nairobi_direct` delivery areas from the existing MongoDB database, geocodes them one at a time (at least 1.1 seconds apart), and accepts only unambiguous results within Kenya.
- It does not overwrite coordinates already marked verified.
- Accepted OSM place points are saved with a conservative 0.75 km strict auto-match radius. Beyond that radius, the matcher can show up to four nearby verified areas for customer confirmation (up to the existing 15 km suggestion limit).
- Unmatched or ambiguous place names are skipped for manual review. It does not invent coordinates or change fees.

These are geocoded place reference points, not legal delivery-boundary polygons. A nearby suggestion must still be confirmed by the customer. Existing fees, excluded areas, parcel rules and payment-on-delivery rules are unchanged.

## Run once against the production MongoDB database

Run from the `backend/` directory in a trusted local terminal with the backend dependencies installed. Use the same production MongoDB connection string configured in Render, but do not commit it to GitHub or paste it into chat.

1. Set `MONGODB_URI` in your terminal environment to the production Atlas connection string.
2. Run a dry run first:

   ```bash
   node scripts/geocode-delivery-locations.js
   ```

3. Review the `FOUND` and `SKIP` lines. If the results look correct, apply them:

   ```bash
   node scripts/geocode-delivery-locations.js --apply
   ```

On PowerShell, set the variable for the current terminal with:

```powershell
$env:MONGODB_URI="your-production-mongodb-connection-string"
node scripts/geocode-delivery-locations.js
node scripts/geocode-delivery-locations.js --apply
```

The script updates the existing database records directly. It does not require a database reset or reseeding. It can take a few minutes because it respects Nominatim's public-service rate limit.

## Deploy code

Deploy the updated backend files to the existing Render service. No frontend change is needed for this backend matching fix. After the one-time coordinate setup, test GPS from multiple Nairobi areas and confirm the selected delivery area and fee before placing an order.

## Tests

From `backend/`:

```bash
node --test tests/deliveryGeocoder.test.js
```
