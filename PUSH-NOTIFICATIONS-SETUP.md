# M&M Luxe House — Admin order push notifications

The private admin app now supports browser push notifications for new orders. Push alerts are sent to each device subscribed by a signed-in administrator. Customer checkout and email delivery do not depend on push delivery.

## Backend configuration (Render)

Generate a VAPID key pair once from the backend folder:

```bash
node scripts/generate-vapid-keys.js
```

Add the three printed values to the existing Render backend service under **Environment**:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY` — secret; do not commit or share it
- `VAPID_SUBJECT` — `mailto:orders@mmluxe.co.ke` (use a monitored contact address if preferred)

Keep the same key pair permanently. Changing it invalidates existing browser subscriptions. Redeploy the backend after saving the variables.

## Admin deployment

Deploy the updated `mm-luxe-admin` folder to the existing admin static host. The admin origin must already be included in the backend's `ADMIN_ORIGINS` allowlist. The admin site must use HTTPS; the service worker is served from `/sw.js` and has root scope.

## Enable on a device

1. Open the deployed admin website in Chrome on the phone or computer.
2. Sign in and open **Settings → Order push notifications**.
3. Select **Enable on this device** and allow browser notifications.
4. Repeat on each additional device/browser that should receive alerts.

The phone can receive alerts while the admin tab is closed, provided Chrome has not been force-stopped, notifications are allowed, and the device has network connectivity. Android battery/background restrictions may delay delivery. iOS support requires adding the admin site to the Home Screen and using a supported iOS version.

## Validation

Place a small test order after both deployments and after enabling a device. The device should display the order number, customer name, and total. Tapping the notification opens the admin Orders page. The browser subscription is stored against the signed-in administrator; expired push endpoints are removed automatically.

No VAPID secret is embedded in the frontend or committed to this project. Push delivery failures are logged and do not affect successful order creation or customer email notifications.
