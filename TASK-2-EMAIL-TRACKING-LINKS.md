# Task 2 — Order confirmation email tracking links

## Implemented

- Every newly created order receives a cryptographically random 256-bit tracking token.
- Only the SHA-256 digest is stored in MongoDB (`trackingTokenHash`); the plaintext token is passed directly to the customer notification and is not included in the API order response, merchant email, push notification, or stored order document.
- Customer confirmation emails include a prominent **Track your order** button and a plain-text tracking URL.
- The URL carries the token in the page fragment (`#token=...`). The browser submits it in the request body to the read-only `/api/orders/track/access` endpoint. The fragment is not sent to the storefront server in the initial page request or in the referrer header.
- Token access returns the same minimal public status payload as manual tracking. It does not return customer contact details, delivery address, payment references, internal notes, or other private order fields.
- The existing manual order-number plus checkout-contact lookup remains available.
- Tracking links automatically refresh order status using the existing polling behaviour.
- New token index is explicitly created during database initialization.

## Customer email conditions

The tracking link is included when the customer supplied an email address and the existing Resend customer-notification configuration is active. Customer email remains optional. The shop fallback email used by Paystack is not treated as the customer's personal email and does not receive customer confirmation emails.

## Configuration

No new environment variable is required. `STOREFRONT_BASE_URL` may be set to the public storefront origin; when absent, the link defaults to `https://mmluxe.co.ke`. Existing Resend configuration remains required for email delivery.

## Compatibility

- Existing orders created before this release do not have tracking tokens and retain manual tracking.
- New orders created after deployment receive email links.
- Existing manual tracking lookup is unchanged.

## Verification performed

- JavaScript syntax checks passed for changed backend and storefront files.
- 20 targeted tests passed, covering token generation and hashing, public tracking payload minimization, customer email link delivery, existing manual tracking normalization, Paystack signature validation, and admin login security helper behaviour.
- The administrator authentication integration test could not run in this build environment because the `mongoose` dependency is not installed. No live database or email delivery test was performed.

## Deployment verification

1. Deploy the updated project to the existing backend and storefront hosting targets.
2. Confirm the backend starts and creates the `trackingTokenHash_1` index.
3. Place a new test order with a customer email address.
4. Confirm the customer email contains the **Track your order** button.
5. Open the link in a private/incognito browser session. The tracking page should display the order without asking for an order number, email, or phone number.
6. Confirm the manual tracking form still works when the page is opened without an email link.
7. Confirm the shop notification email does not contain the customer's private tracking token.
