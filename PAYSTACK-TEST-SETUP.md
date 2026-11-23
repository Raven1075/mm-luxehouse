# Paystack test-mode setup (M&M Luxe House)

This integration uses Paystack-hosted Checkout in KES. The backend calculates the order total, initializes the transaction, and verifies it before the order is marked paid. The browser never receives the secret key.

## 1. Add test credentials to Render

In the existing Render backend Web Service, open **Environment** and add:

- `PAYSTACK_PUBLIC_KEY` — your Paystack **test** public key (`pk_test_...`)
- `PAYSTACK_SECRET_KEY` — your Paystack **test** secret key (`sk_test_...`)
- `PAYSTACK_WEBHOOK_SECRET` — optional webhook signing secret if your Paystack dashboard supplies a separate `whsec_...` value. If left blank, the integration verifies the signature using `PAYSTACK_SECRET_KEY`.
- `PUBLIC_APP_URL` — optional; set to the full public storefront/backend origin, e.g. `https://your-service.onrender.com` with no trailing slash. If omitted, the callback URL is derived from the incoming request.

Never add the secret key to frontend JavaScript, GitHub source files, or a message/chat.

## 2. Configure the test webhook in Paystack

In Paystack Dashboard **Test Mode → Developers → API configuration**, set the webhook URL to:

`https://YOUR-RENDER-SERVICE/api/payments/paystack/webhook`

Use the test-mode webhook configuration, not the live-mode one.

## 3. Test checkout

1. Deploy the updated project to Render.
2. On the storefront, add a product to the bag and go to checkout.
3. Select a delivery area with a confirmed delivery fee.
4. Choose **Pay online with Paystack** and enter a valid email address.
5. Complete the hosted Paystack test checkout.
6. Confirm that the browser returns to checkout and displays the verified payment status.
7. In Paystack Test Mode, confirm the transaction and webhook delivery.

Paystack test card details are documented at https://paystack.com/docs/v2/ke/developer-tools/integration/test-payments. A common successful test card is `4084 0840 8408 4081`, CVV `408`, with any future expiry date. Test mode does not move real money.

## Notes

- Paystack is offered only when the delivery fee is known, because the server must charge the exact final total.
- M-Pesa and pay-on-delivery options remain available according to the existing delivery rules.
- Orders are marked paid only after the backend verifies the transaction status, KES currency, amount, and matching order reference.
- A successful browser redirect alone is never treated as proof of payment.
