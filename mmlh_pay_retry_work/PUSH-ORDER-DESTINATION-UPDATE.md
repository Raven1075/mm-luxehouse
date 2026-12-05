# Order push notification destination update

New-order push notifications now include the order's MongoDB ObjectId and open the matching Admin detail route (`/#/orders/<orderId>`). The service worker continues to use the notification's URL, and rejects cross-origin destinations by falling back to the Admin Orders page. Test notifications remain pointed at `/#/settings`.

## Deployment

1. Deploy the updated `backend/` directory with the Backend + Storefront service.
2. Deploy the updated `mm-luxe-admin/` static site so the changed service worker is published.
3. On Android Chrome, open the Admin site and allow it to update the service worker. If needed, close and reopen the Admin site after deployment.
4. Place a test order. Tap its push notification and confirm that the matching order detail page opens.

No VAPID key rotation or subscription reset is required.
