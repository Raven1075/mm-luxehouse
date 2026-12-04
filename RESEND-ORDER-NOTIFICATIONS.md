# Resend order email notifications

The backend sends two independent transactional emails after an order is successfully saved:

- Merchant notification to `ORDER_NOTIFICATION_EMAIL` for every new order.
- Customer confirmation to the customer's checkout email, only when one was provided.

Email delivery is deliberately non-blocking: a Resend outage or rejected email does not undo the order or prevent checkout from returning success. Failures are logged in the Render service logs with the recipient role and provider error.

## Render environment variables

Set these on the existing Render backend service:

```text
RESEND_API_KEY=re_xxxxxxxxxxxxxxxxx
RESEND_FROM_EMAIL=M&M Luxe House <shop@mmluxe.co.ke>
ORDER_NOTIFICATION_EMAIL=shop@mmluxe.co.ke
```

Use the actual inbox where you want to receive order alerts. `RESEND_FROM_EMAIL` must use a sending domain verified in your Resend account. Do not use a customer's address as the sender.

## Resend setup

1. Create/sign in to the Resend account.
2. Add a sending domain you control (for example, `mmluxe.co.ke`) and publish the exact DNS records Resend supplies in Cloudflare.
3. Wait until Resend marks the domain as verified.
4. Create an API key with permission to send email and add it as `RESEND_API_KEY` in Render.
5. Set `RESEND_FROM_EMAIL` to an address on the verified domain, such as `M&M Luxe House <shop@mmluxe.co.ke>` (the mailbox itself does not necessarily need to exist for sending).
6. Set `ORDER_NOTIFICATION_EMAIL=shop@mmluxe.co.ke` so new-order alerts reach the store inbox.
7. Redeploy/restart the Render service.

## Behaviour and privacy

- The merchant receives the order number, customer contact details, line items, subtotal, delivery details, delivery fee and total, plus payment method/status.
- The customer receives an order-received confirmation with their order summary and delivery/payment details.
- If the customer leaves email blank, no customer email is attempted; merchant notification still works.
- No API key is exposed to the browser.
- Existing orders are not emailed retroactively; notifications trigger for newly created orders only.

## Verification

Place a low-value test order with a customer email, then verify both inboxes and the Resend email logs. Place another test order with the email field blank and verify that only the merchant notification is sent. Check Render logs if either email is rejected.
