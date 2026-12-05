'use strict';

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'M&M Luxe House';
  const options = {
    body: data.body || 'A new order has been placed.',
    icon: '/assets/logo.webp',
    badge: '/assets/logo.webp',
    tag: data.tag || 'mm-luxe-order',
    renotify: true,
    data: { url: data.url || '/#/orders' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const requestedUrl = event.notification.data && event.notification.data.url || '/#/orders';
  // Only navigate within this Admin origin; notification payloads must never
  // be able to redirect an administrator to an external site.
  let target;
  try {
    const parsed = new URL(requestedUrl, self.location.origin);
    target = (parsed.origin === self.location.origin ? parsed : new URL('/#/orders', self.location.origin)).href;
  } catch (_) {
    target = new URL('/#/orders', self.location.origin).href;
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
