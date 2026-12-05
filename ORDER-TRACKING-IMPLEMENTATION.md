# Customer order tracking

Implemented status-based tracking for M&M Luxe House. No rider GPS, live location sharing, courier API, new environment variables, or database migration are required.

## Customer experience
- Customers open `/track-order.html` from the storefront navigation/footer or the checkout confirmation screen.
- They enter their order number and the checkout email address or phone number.
- Phone verification normalizes Kenyan formats (`07…`, `+2547…`, and `2547…`). Email matching is case-insensitive. Order-number dashes are inserted automatically as customers type and the API accepts the number with or without dashes.
- The public timeline shows Order placed, Order confirmed, Processing, Dispatched, and Delivered. The internal preparation/ready-for-dispatch activity remains within Processing and is not a customer-facing stage.
- Cancelled orders display a separate cancellation notice.
- Courier name, tracking reference, optional courier URL, and customer update appear after dispatch if Admin has supplied them.
- The public response excludes customer contact details, delivery address/GPS coordinates, payment references, and internal notes. Responses are not cached. Verified order details are kept in session storage for the current browser tab, so refresh does not require re-entry; the details are not placed in the URL or persistent local storage. The page refreshes status automatically every 45 seconds while open and refreshes when the customer returns to the tab. Tracking lookups use a separate per-IP limiter from order creation.

## Admin experience
- Existing order status actions drive the tracking timeline.
- Order detail has a Customer tracking details panel for courier, tracking reference, optional HTTP(S) courier link, and a short customer-visible update.
- Only staff with order-management permission can edit those fields.

## API
- `POST /api/orders/track` with `{ "orderNumber": "MM-…", "contact": "email-or-phone" }`
- `PATCH /api/admin/orders/:id/tracking` for authenticated Admin tracking metadata.

## Deployment
Deploy the Backend + Storefront service and the separate Admin static site from the updated project. No migration or new secrets are required. After deployment, place a test order, look it up using the checkout contact, then update its status in Admin and verify the customer timeline. Add a courier reference/link on the order after dispatch to verify those optional details.
