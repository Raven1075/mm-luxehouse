(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  MM.route('/settings', { title: 'Settings', permission: 'settings:manage', async render() {
    const [data, me, shops] = await Promise.all([MM.api('GET', '/api/admin/settings'), MM.api('GET', '/api/admin/auth/me'), MM.api('GET', '/api/admin/shops')]);
    const s = data.settings;
    const shop = shops.shops.find(item => me.activeShop && item.id === me.activeShop.id) || null;

    const parcelFee = h('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', value: s.parcelFee === null ? '' : s.parcelFee, placeholder: 'To be confirmed' });
    const gps = h('input', { type: 'checkbox', checked: !!s.gpsMatchingEnabled });
    const accuracy = h('input', { type: 'number', min: '50', max: '20000', step: '50', value: s.gpsMaxAccuracyM });
    const radius = h('input', { type: 'number', min: '0.1', max: '50', step: 'any', value: s.gpsDefaultRadiusKm });
    const low = h('input', { type: 'number', min: '1', max: '1000', step: '1', value: s.lowStockThreshold });
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    const save = h('button', { class: 'btn primary', type: 'submit' }, 'Save settings');

    const form = h('form', { novalidate: true, onsubmit: async event => {
      event.preventDefault(); error.hidden = true;
      const body = {};
      const newFee = parcelFee.value === '' ? null : Number(parcelFee.value);
      if (newFee !== s.parcelFee) body.parcelFee = newFee;
      if (gps.checked !== !!s.gpsMatchingEnabled) body.gpsMatchingEnabled = gps.checked;
      if (Number(accuracy.value) !== s.gpsMaxAccuracyM) body.gpsMaxAccuracyM = Number(accuracy.value);
      if (Number(radius.value) !== s.gpsDefaultRadiusKm) body.gpsDefaultRadiusKm = Number(radius.value);
      if (Number(low.value) !== s.lowStockThreshold) body.lowStockThreshold = Number(low.value);
      if (!Object.keys(body).length) return ui.toast('Nothing to save.');
      if ('parcelFee' in body && !(await ui.confirm({ title: 'Change the parcel fee?', message: `Parcel destinations will cost ${newFee === null ? 'an amount “to be confirmed”' : MM.money(newFee)} from now on, instead of ${s.parcelFee === null ? 'to be confirmed' : MM.money(s.parcelFee)}. This applies to new orders straight away.`, confirmLabel: 'Change fee' }))) return;
      save.disabled = true;
      try { await MM.api('PUT', '/api/admin/settings', { body }); ui.toast('Settings saved.'); MM.render(); }
      catch (err) { ui.showError(err, error); save.disabled = false; }
    } }, error,
      h('div', { class: 'card card-pad mb' }, h('h2', { class: 'mb' }, 'Delivery fees'),
        ui.field({ label: 'Parcel / courier fee (KSh)', control: parcelFee, hint: 'Charged for every parcel destination without its own fee. Leave blank to confirm it with each customer. Nairobi fees are set per location under Delivery.' })),
      h('div', { class: 'card card-pad mb' }, h('h2', { class: 'mb' }, 'GPS matching'),
        h('p', { class: 'muted' }, 'When a customer taps “Detect my delivery area”, the server asks OpenStreetMap to identify the nearby neighbourhood and matches it to your delivery-area list. No area coordinates need to be entered first.'),
        h('div', { class: 'field mt' }, h('label', { class: 'check' }, gps, 'Automatically detect the customer’s delivery area'), h('span', { class: 'hint' }, 'If GPS is denied, the lookup fails or the area is not recognised, customers can search for their area or enter the address manually. They can also change an automatically suggested area.')),
        h('div', { class: 'form-grid' }, ui.field({ label: 'Largest GPS error accepted (metres)', control: accuracy }), ui.field({ label: 'Fallback radius for verified map points (km)', control: radius }))),
      h('div', { class: 'card card-pad mb' }, h('h2', { class: 'mb' }, 'Inventory'),
        ui.field({ label: 'Low-stock warning at', control: low, hint: 'Tracked products with this many units or fewer are flagged as low stock.' })),
      save);

    const shopCard = h('div', { class: 'card card-pad' }, h('h2', { class: 'mb' }, 'Shop'), h('dl', { class: 'kv' },
      h('dt', null, 'Name'), h('dd', null, shop ? shop.name : '—'), h('dt', null, 'Short name'), h('dd', null, shop ? shop.slug : '—'),
      h('dt', null, 'Domains'), h('dd', null, shop && shop.domains.length ? shop.domains.join(', ') : 'None')),
      h('p', { class: 'muted small mt' }, 'The shop’s name and domains are managed by a super administrator.'));

    const pushStatus = h('p', { class: 'muted small', role: 'status' }, 'Checking notification status…');
    const pushError = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    const enablePush = h('button', { class: 'btn primary', type: 'button' }, 'Enable on this device');
    const disablePush = h('button', { class: 'btn secondary', type: 'button', hidden: true }, 'Disable on this device');
    const testPush = h('button', { class: 'btn secondary', type: 'button', hidden: true }, 'Send test notification');
    const pushCard = h('section', { class: 'card card-pad mb' },
      h('h2', { class: 'mb' }, 'Order push notifications'),
      h('p', { class: 'muted' }, 'Receive an alert on this phone or computer as soon as a customer places an order. Allow notifications when your browser asks. Keep this admin site installed or available in your browser.'),
      pushStatus, pushError, h('div', { class: 'actions wrap' }, enablePush, testPush, disablePush));

    const setPushError = message => { pushError.textContent = message; pushError.hidden = !message; };
    const decodeVapidKey = value => {
      const padding = '='.repeat((4 - value.length % 4) % 4);
      const raw = atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'));
      return Uint8Array.from(raw, character => character.charCodeAt(0));
    };
    const refreshPushStatus = async () => {
      try {
        const state = await MM.api('GET', '/api/admin/push/status');
        const registration = await navigator.serviceWorker.getRegistration('/');
        const localSubscription = registration && await registration.pushManager.getSubscription();
        pushStatus.textContent = `${state.devices} device${state.devices === 1 ? '' : 's'} enabled for this administrator. ${localSubscription ? 'This device is receiving order alerts.' : 'This device is not enabled yet.'}`;
        enablePush.hidden = !!localSubscription;
        disablePush.hidden = !localSubscription;
        testPush.hidden = !localSubscription;
      } catch (err) { pushStatus.textContent = err.message || 'Notification status is unavailable.'; }
    };
    enablePush.addEventListener('click', async () => {
      enablePush.disabled = true; setPushError('');
      try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('Push notifications are not supported by this browser. Try Chrome on Android or desktop.');
        if (!window.isSecureContext) throw new Error('Push notifications require the secure HTTPS admin website.');
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Notifications are blocked. Allow notifications for the admin website in your browser settings, then try again.');
        const keyData = await MM.api('GET', '/api/admin/push/public-key');
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeVapidKey(keyData.publicKey) });
        await MM.api('POST', '/api/admin/push/subscribe', { body: { subscription: subscription.toJSON() } });
        pushStatus.textContent = 'Enabled on this device. New orders will trigger a push alert.';
        ui.toast('Order push notifications enabled.');
        await refreshPushStatus();
      } catch (err) { setPushError(err.message || 'Could not enable push notifications.'); }
      finally { enablePush.disabled = false; }
    });
    testPush.addEventListener('click', async () => {
      testPush.disabled = true; setPushError('');
      try {
        const result = await MM.api('POST', '/api/admin/push/test', { body: {} });
        pushStatus.textContent = result.message || 'Test notification sent. Check this device.';
        ui.toast(result.message || 'Test notification sent.');
        await refreshPushStatus();
      } catch (err) { setPushError(err.message || 'Could not send a test notification.'); }
      finally { testPush.disabled = false; }
    });
    disablePush.addEventListener('click', async () => {
      disablePush.disabled = true; setPushError('');
      try {
        const registration = await navigator.serviceWorker.getRegistration('/');
        const subscription = registration && await registration.pushManager.getSubscription();
        if (subscription) {
          await MM.api('DELETE', '/api/admin/push/subscription', { body: { endpoint: subscription.endpoint } });
          await subscription.unsubscribe();
        }
        await refreshPushStatus();
        ui.toast('Push notifications disabled on this device.');
      } catch (err) { setPushError(err.message || 'Could not disable push notifications.'); }
      finally { disablePush.disabled = false; }
    });
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      pushStatus.textContent = 'This browser does not support web push. Use Chrome on Android or desktop.';
      enablePush.disabled = true;
    } else { void refreshPushStatus(); }

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Store'), h('h1', null, 'Settings'), h('p', null, 'Settings belong to the shop you are working in.'))),
      h('div', { class: 'split' }, form, h('div', { class: 'stack' }, pushCard, shopCard)));
  } });
})();
