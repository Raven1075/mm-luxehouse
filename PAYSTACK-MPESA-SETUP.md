# Paystack M-Pesa setup — M&M Luxe House

## Implemented flow

- Checkout offers Paystack M-Pesa STK Push for known delivery locations with a confirmed delivery fee.
- Eligible Nairobi direct-delivery locations retain pay-on-delivery.
- Unlisted/manual-review delivery addresses cannot start an online charge until the delivery fee is confirmed. This prevents charging a subtotal that excludes an unknown delivery fee.
- Customer email remains optional. If absent, the backend supplies the M&M Luxe House shop email `shop@mmluxe.co.ke` to Paystack. This fallback is used only for the gateway request and is not saved as the customer's email.
- The customer phone number is normalized to international `+254` format.
- Amounts are sent in KES cents (KES × 100).
- The Charge API is used with `mobile_money.provider = mpesa`.
- The order remains unpaid until a signed webhook is received and the transaction is independently verified with Paystack.
- Verification checks the transaction reference, success status, KES currency, exact amount and mobile-money channel.
- Webhook processing is idempotent. Paystack orders cannot be manually marked paid in Admin.
- Creating an online-payment order does not show the successful order-confirmation screen. Checkout shows a payment-pending state until the backend verifies payment as paid.
- The checkout polls the order's payment status. After 180 seconds, the backend can call Verify Transaction if no webhook has updated the order.
- Failed payments show a Retry M-Pesa action on the existing order. Retry first reconciles the previous Paystack reference; it starts a new charge only after the previous attempt is confirmed unsuccessful. A pending/uncertain attempt cannot be charged again until its result is known.

## Render environment variables

Set these on the existing Render backend service:

```env
PAYSTACK_ENABLED=true
PAYSTACK_SECRET_KEY=sk_test_REPLACE_WITH_TEST_SECRET
PAYSTACK_WEBHOOK_SECRET=whsec_REPLACE_WITH_DASHBOARD_WEBHOOK_SECRET
```

Do not add either secret to the frontend, source control, ZIP archive, or chat. `PAYSTACK_WEBHOOK_SECRET` is the webhook signing secret generated/displayed by Paystack for the webhook endpoint; it is distinct from the API secret key. The backend validates the modern timestamped `Paystack-Signature` header with a 300-second tolerance and constant-time comparison. The deprecated `X-Paystack-Signature` header remains supported as a temporary compatibility fallback using `PAYSTACK_SECRET_KEY`. Configure the new webhook secret in Render before relying on modern signatures.

For test mode, use the `sk_test_...` key. After all test transactions pass, replace it with the live `sk_live_...` key. Keep `PAYSTACK_ENABLED=true` only when the desired key is present and the merchant account has M-Pesa activated.

## Paystack Dashboard

1. Sign in to the Paystack dashboard for the Kenya business account.
2. In Preferences, enable **Mobile Money**.
3. In the payout/settlement account settings, select the verified M-Pesa wallet and confirm the Safaricom number.
4. Under Developers / Webhooks, configure this HTTPS endpoint:

   `https://api.mmluxe.co.ke/api/orders/webhooks/paystack`

5. Subscribe to `charge.success`. The handler also accepts `charge.failed` if delivered.
6. Use test credentials and the provider's documented test flow before switching to live credentials.

Paystack's M-Pesa STK flow requires customer authorization on the handset and has a 180-second response window. The dashboard must have Mobile Money enabled. M-Pesa settlement is controlled by the payout account selected in the Paystack dashboard and is subject to Paystack account eligibility and verification.

## Test checklist

- [ ] Render test API secret and `PAYSTACK_WEBHOOK_SECRET` are configured; no live key used during testing.
- [ ] `PAYSTACK_ENABLED=true` and `/api/orders/payment-config` returns `mpesaOnlineEnabled: true`.
- [ ] Checkout shows M-Pesa only for known delivery locations with a confirmed fee.
- [ ] Eligible Nairobi direct-delivery locations still show pay-on-delivery.
- [ ] Email supplied: Paystack receives the customer's email.
- [ ] Email omitted: Paystack receives `shop@mmluxe.co.ke`; customer's stored email remains blank.
- [ ] M-Pesa STK prompt is sent to the entered Kenyan phone number.
- [ ] Successful payment updates the order to `paid` only after webhook signature and transaction verification.
- [ ] Failed/abandoned payment changes status to `failed` and releases reserved stock once.
- [ ] Pending M-Pesa orders do not display the successful Order Received confirmation.
- [ ] A verified successful payment opens the existing order confirmation screen.
- [ ] Failed payment shows Retry M-Pesa and reuses the same order number.
- [ ] A slow/uncertain payment can be checked again; a second charge is blocked while the first attempt remains pending.
- [ ] Duplicate webhook does not double-update or release stock twice; webhook events are durably recorded and retried after transient failures or process restarts.
- [ ] Incorrect amount, currency, reference or channel does not mark an order paid.
- [ ] Admin cannot manually mark a Paystack order paid or dispatch it before verified payment.
- [ ] A delayed/missed webhook is reconciled through Verify Transaction after 180 seconds.
- [ ] M-Pesa payout account is verified in Paystack before live launch.

## Operational notes

- A network timeout during charge creation is treated as an uncertain result, not a definitive failure. The locally generated reference is stored before the request so a later webhook or Verify Transaction can reconcile it. The customer is shown a payment-pending screen; the check action reconciles the existing reference before permitting a retry.
- Orders with unlisted locations are not charged until their delivery fee is known. A future enhancement can let staff confirm the fee and then issue a payment request from the Admin order screen.
- M-Pesa refunds are handled through Paystack support according to its Kenya M-Pesa refund process; this build does not initiate automated M-Pesa refunds.
