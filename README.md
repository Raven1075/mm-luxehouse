# M&M Luxe House — storefront

## Run it
1. Install Node.js 18+ and MongoDB (local, or an Atlas URI).
2. `npm install`
3. Copy `.env.example` to `.env`. Set `MONGODB_URI` and, to use the admin page, `ADMIN_TOKEN` (12+ random characters).
4. `npm start`, then open `http://localhost:3000`.

On first start the server seeds the approved delivery list into MongoDB (`npm run seed` does the same on demand). Seeding only adds missing locations and never overwrites admin edits.
Opening `frontend/index.html` directly still browses the catalogue, but checkout needs the server and database.

## Checkout
- `frontend/checkout.html`, `js/checkout.js`, `css/checkout.css`. The cart drawer has a **Checkout** button; WhatsApp ordering remains as the secondary option.
- Prices and delivery fees are recalculated on the server (`backend/services/orderBuilder.js`) from `frontend/js/products.js` and the database. The browser's figures are never trusted.
- Delivery list and fees: `backend/data/deliveryLocations.js` (seed) and the `DeliveryLocation` collection (live, editable).
- Nairobi direct delivery: pay on delivery or M-Pesa. Parcel/courier destinations are charged a flat KSh 300 (editable under Settings in the admin page) and must pay by M-Pesa in advance. Excluded areas (Gatundu, Mavoko, Ndenderu) and unlisted addresses: M-Pesa only, with the fee "to be confirmed".
- Receipts print from the confirmation screen (`Print receipt`).

## Admin: `/admin.html`
Enter `ADMIN_TOKEN` to edit locations (zone, fee, pay-on-delivery, active, coordinates), the parcel fee (default KSh 300), GPS settings, and view recent orders.

## GPS matching (off by default)
Reference coordinates are empty on purpose. To turn matching on: add latitude/longitude for a location in the admin page, tick **Verified**, then enable **Match GPS to delivery areas** in Settings. Until then, "Use my location" still saves the customer's coordinates with the order but asks them to pick their area. Matching uses distance to verified points within a radius, never text similarity, and asks the customer to choose when two nearby areas have different fees.

## Tests
`npm test` covers the delivery fees and overrides, payment rules, order pricing and GPS matching.

## Not yet connected
- M-Pesa (Daraja): orders are saved with payment status "awaiting M-Pesa payment" and the confirmation tells the customer you will send payment details. No STK push or callback exists yet. Keep Daraja credentials in `.env` only.
- If the server can't be reached, area search falls back to `frontend/js/delivery-fallback.js` (display only; orders are disabled). Regenerate it with `npm run build:fallback` after editing the seed list.
- Catalogue items and prices in `frontend/js/products.js` are placeholders.
