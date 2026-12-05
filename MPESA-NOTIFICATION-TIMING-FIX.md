# M-Pesa notification timing fix

- Paystack/M-Pesa orders no longer trigger customer email, merchant email, or push notifications at order creation.
- Notifications are dispatched only after a successful transaction has been independently verified and the order payment state is `paid`.
- A persisted notification claim prevents duplicate dispatches; stale claims can be recovered on a later verified-payment reconciliation.
- A fresh private tracking token is generated only after payment confirmation. Only its SHA-256 hash is stored; the raw token is included in the customer confirmation email.
- Pay-on-delivery (POD) notification dispatch remains on the original order-creation path and its logic is unchanged.
- No payment initiation, pricing, delivery, inventory, or checkout behaviour was intentionally changed.

Verification: JavaScript syntax checks passed. Focused notification timing, order email, and push notification tests: 9 passed. Live Paystack/Resend/push delivery has not been tested.
