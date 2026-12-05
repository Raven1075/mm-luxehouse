# Tracking confirmation flow and favicon fix

- Checkout order creation now returns the cryptographically random tracking bearer token to the same customer session that created the order. The database stores only its SHA-256 hash.
- The confirmation-page “Track this order” link includes that token in the URL fragment, allowing direct read-only tracking without entering order details again.
- For verified Paystack M-Pesa payments, the email notification workflow continues to issue its own private token. Its hash is stored separately so the email link does not invalidate the confirmation-page link.
- The public tracking endpoint accepts either hash and returns only the existing limited public tracking payload.
- Homepage/manual tracking no longer restores saved order number/contact credentials from sessionStorage. A visit through the homepage therefore always requires fresh order details. Private token links bypass the form.
- Added the existing storefront favicon and Apple touch icon to the tracking page.
- POD order notification dispatch and behaviour were not changed.

Validation: syntax checks passed; focused tracking, email and M-Pesa notification tests passed (13/13). The full backend test run had 85 passing tests and 6 blocked by missing local `mongoose`/`redis` dependencies. No live browser, database or payment-provider test was performed.
