(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  MM.route('/settings', { title: 'Settings', permission: 'settings:manage', async render() {
    const [data, me, shops] = await Promise.all([MM.api('GET', '/api/admin/settings'), MM.api('GET', '/api/admin/auth/me'), MM.api('GET', '/api/admin/shops')]);
    const s = data.settings;
    const shop = shops.shops.find(item => me.activeShop && item.id === me.activeShop.id) || null;

    const parcelFee = h('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', value: s.parcelFee === null ? '' : s.parcelFee, placeholder: 'To be confirmed' });
    const gps = h('input', { type: 'checkbox', checked: !!s.gpsMatchingEnabled, disabled: !s.gpsMatchingEnabled && data.verifiedLocations === 0 });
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
        h('p', { class: 'muted' }, data.verifiedLocations ? `${data.verifiedLocations} location${data.verifiedLocations === 1 ? ' has' : 's have'} verified coordinates.` : 'No location has verified coordinates yet, so GPS matching cannot be turned on.'),
        !data.verifiedLocations ? h('p', null, h('a', { href: '#/delivery' }, 'Open Delivery to add coordinates')) : null,
        h('div', { class: 'field mt' }, h('label', { class: 'check' }, gps, 'Match “Use my location” to the nearest delivery area'), h('span', { class: 'hint' }, 'When off, customers’ coordinates are still saved with their order but they choose their area themselves.')),
        h('div', { class: 'form-grid' }, ui.field({ label: 'Largest GPS error accepted (metres)', control: accuracy }), ui.field({ label: 'Default match radius (km)', control: radius }))),
      h('div', { class: 'card card-pad mb' }, h('h2', { class: 'mb' }, 'Inventory'),
        ui.field({ label: 'Low-stock warning at', control: low, hint: 'Tracked products with this many units or fewer are flagged as low stock.' })),
      save);

    const shopCard = h('div', { class: 'card card-pad' }, h('h2', { class: 'mb' }, 'Shop'), h('dl', { class: 'kv' },
      h('dt', null, 'Name'), h('dd', null, shop ? shop.name : '—'), h('dt', null, 'Short name'), h('dd', null, shop ? shop.slug : '—'),
      h('dt', null, 'Domains'), h('dd', null, shop && shop.domains.length ? shop.domains.join(', ') : 'None')),
      h('p', { class: 'muted small mt' }, 'The shop’s name and domains are managed by a super administrator.'));

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Store'), h('h1', null, 'Settings'), h('p', null, 'Settings belong to the shop you are working in.'))),
      h('div', { class: 'split' }, form, h('div', { class: 'stack' }, shopCard)));
  } });
})();
