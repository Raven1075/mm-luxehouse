# Task 3 — M-Pesa payment number dialog

## Implemented
- Checkout opens a dedicated M-Pesa number dialog when the customer selects online M-Pesa and clicks Place Order.
- The field is prefilled from the checkout contact number and can be changed before the order is submitted.
- Kenyan phone numbers are normalized and validated on both the client and server.
- The selected payment destination is stored separately at `payment.phone`; `customer.phone` remains the order/delivery contact number.
- The initial Paystack STK request and subsequent payment retries use the saved payment destination.
- Existing order-number/contact-phone checks for payment retry and payment-status lookup remain unchanged.
- The payment destination is omitted from customer-facing order responses and notification payloads.
- Existing orders without `payment.phone` remain compatible: retries fall back to the customer's checkout phone.

## Files changed
- `frontend/checkout.html`
- `frontend/js/checkout.js` and its Brotli sidecar
- `frontend/css/checkout.css` and its Brotli sidecar
- `backend/models/Order.js`
- `backend/routes/orders.js`
- `backend/tests/checkout.test.js`

## Deployment and testing
No new environment variables or database migration are required. The new nested payment field is additive. Run `npm ci` and `npm test` in `backend/` after replacing the project source. Verify with a low-value test order using (1) the same number as the checkout contact and (2) a different M-Pesa number. Confirm the prompt arrives at the selected payment number while the order's customer phone remains unchanged.
