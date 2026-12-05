# M&M Luxe House — Admin order push notifications

The private admin app now supports browser push notifications for new orders. Push alerts are sent to each device subscribed by a signed-in administrator. Customer checkout and email delivery do not depend on push delivery.

## Backend configuration (Render)

If VAPID keys are already configured in Render, keep that existing pair and do not generate another one. If they are not configured yet, generate a pair once from the backend folder:

```bash
node scripts/generate-vapid-keys.js
```

Add the three printed values to the existing Render backend service under **Environment**:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY` — secret; do not commit or share it
- `VAPID_SUBJECT` — `mailto:shop@mmluxe.co.ke` (use a monitored contact address if preferred)

Set `VAPID_SUBJECT` to `mailto:shop@mmluxe.co.ke`. Keep the same public/private key pair permanently: changing it invalidates existing browser subscriptions. Redeploy the backend after saving the variables. Never put the private key in the Admin static site or commit it to Git.

## Admin deployment

Deploy the updated `mm-luxe-admin` folder to the existing admin static host after the backend is deployed. The Settings page now includes a **Send test notification** control so you can validate delivery without creating a customer order. The admin origin must already be included in the backend's `ADMIN_ORIGINS` allowlist. The admin site must use HTTPS; the service worker is served from `/sw.js` and has root scope.

## Contact email

Use `shop@mmluxe.co.ke` as the store contact address. In the existing Render backend environment, set `ORDER_NOTIFICATION_EMAIL=shop@mmluxe.co.ke` for merchant order emails. The Resend sender can be `M&M Luxe House <shop@mmluxe.co.ke>` once the domain is verified in Resend.

## Enable on a device

1. Open the deployed admin website in Chrome on the phone or computer.
2. Sign in and open **Settings → Order push notifications**.
3. Select **Enable on this device** and allow browser notifications.
4. Repeat on each additional device/browser that should receive alerts.

The phone can receive alerts while the admin tab is closed, provided Chrome has not been force-stopped, notifications are allowed, and the device has network connectivity. Android battery/background restrictions may delay delivery. iOS support requires adding the admin site to the Home Screen and using a supported iOS version.

## Validation

After both deployments, sign in to Admin and use **Settings → Order push notifications → Send test notification**. Confirm that the device displays the test alert and that tapping it opens Admin Settings. Then place a small test order and confirm that the device displays the order number, customer name, and total. Tapping an order notification opens Admin Orders. The browser subscription is stored against the signed-in administrator; expired push endpoints are removed automatically.

No VAPID secret is embedded in the frontend or committed to this project. Push delivery failures are logged and do not affect successful order creation or customer email notifications.
