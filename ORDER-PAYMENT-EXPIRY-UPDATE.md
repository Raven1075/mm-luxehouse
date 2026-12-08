# Order tracking, cancellation and payment expiry update

## Customer tracking page

Courier name, tracking reference, courier tracking URL and customer update remain on the customer-facing Tracking page. The public tracking response includes payment-expiry state without exposing payment references, customer contact details, internal notes or other private order fields.

## Admin cancellation

Administrators with `orders:manage` can cancel eligible open orders even when a Paystack M-Pesa request is pending. Cancellation atomically closes the order and changes an unpaid payment state to `cancelled`. A late Paystack success cannot reopen the order or trigger normal paid-order notifications. If Paystack verifies a success after cancellation/expiry, the order records the late payment reference, amount and timestamp and logs a reconciliation warning for admin review.

## Five-minute unpaid-order expiry

Orders in `new` or `confirmed` status with payment status `pending` expire five minutes after `payment.initiatedAt` (or order creation time for legacy records without that timestamp). A server-side worker checks every five seconds. Expiry sets order status to `cancelled`, payment status to `expired`, records the expiry timestamp/reason and system status-history entry, and releases reserved tracked inventory.

Orders using pay-on-delivery are not treated as awaiting payment. Orders awaiting delivery-fee confirmation are not expired by this payment timer because their payment amount has not yet been confirmed. Failed payment attempts remain available for the existing retry flow until an order is cancelled or otherwise closed.

## Deployment

No database migration is required. The new payment status values and optional history/payment fields are added through the existing Mongoose schema. Deploy the updated backend and admin/frontend assets together so the server worker, admin cancellation controls and customer Tracking page remain in sync.

## Verification performed

- JavaScript syntax checks passed for all changed backend and frontend files.
- Order tracking tests passed, including the new payment-expired payload test.
- The full test suite could not complete in this environment because dependencies `mongoose` and `redis` were not installed; npm dependency installation timed out. Run `npm ci` and `npm test` in the deployment/build environment before release.
