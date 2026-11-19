(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  const TYPES = { nairobi_direct: 'Nairobi direct delivery', parcel: 'Parcel / courier', manual_review: 'Manual review (excluded)' };
  const TYPE_ZONES = { nairobi_direct: ['cbd', 'gikomba', 'ngara', 'close', 'mid', 'far', 'extended'], parcel: ['parcel'], manual_review: ['excluded'] };
  const ZONE_LABEL = { cbd: 'CBD', gikomba: 'Gikomba', ngara: 'Ngara', close: 'Close', mid: 'Mid', far: 'Far', extended: 'Extended', parcel: 'Parcel', excluded: 'Excluded' };

  const feeText = location => location.deliveryType === 'manual_review' ? 'To be confirmed'
    : location.fee === null || location.fee === undefined ? 'Shop parcel fee' : MM.money(location.fee);
  const gpsBadge = location => location.coordinatesVerified ? ui.badge('Verified', 'ok') : location.latitude !== null && location.latitude !== undefined ? ui.badge('Not verified', 'warn') : h('span', { class: 'muted' }, '—');
  const approvedLine = baseline => `${ZONE_LABEL[baseline.zone]} zone · ${baseline.deliveryType === 'manual_review' ? 'to be confirmed' : baseline.fee === null ? 'shop parcel fee' : MM.money(baseline.fee)} · pay on delivery ${baseline.paymentOnDelivery ? 'yes' : 'no'}`;

  /* ---------- add / edit dialog ---------- */
  function locationModal(location, onDone) {
    const editing = !!location;
    const manage = MM.session.can('delivery:manage');
    const name = h('input', { type: 'text', value: location ? location.name : '', maxlength: '100' });
    const region = h('input', { type: 'text', value: location ? location.region || '' : '', maxlength: '100' });
    const aliases = MM.tagInput(location ? location.aliases || [] : [], 'Add an alias', 'Other names people use, then Enter');
    const type = h('select', { value: location ? location.deliveryType : 'nairobi_direct' }, Object.entries(TYPES).map(([value, label]) => h('option', { value }, label)));
    const zone = h('select');
    const fee = h('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', value: location && location.fee !== null && location.fee !== undefined ? location.fee : '' });
    const feeHint = h('span', { class: 'hint' });
    const pod = h('input', { type: 'checkbox', checked: !!(location && location.paymentOnDelivery) });
    const podLabel = h('label', { class: 'check' }, pod, 'Customers can pay on delivery');
    const lat = h('input', { type: 'number', step: 'any', value: location && location.latitude !== null && location.latitude !== undefined ? location.latitude : '' });
    const lng = h('input', { type: 'number', step: 'any', value: location && location.longitude !== null && location.longitude !== undefined ? location.longitude : '' });
    const radius = h('input', { type: 'number', step: 'any', min: '0.1', max: '50', value: location && location.radiusKm ? location.radiusKm : '', placeholder: 'Shop default' });
    const verified = h('input', { type: 'checkbox', checked: !!(location && location.coordinatesVerified) });
    const active = h('input', { type: 'checkbox', checked: location ? location.active : true });
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    const approvedBox = h('div');

    const syncZones = () => {
      const zones = TYPE_ZONES[type.value];
      const keep = zones.includes(zone.value) ? zone.value : (location && zones.includes(location.zone) ? location.zone : (type.value === 'nairobi_direct' ? 'close' : zones[0]));
      zone.replaceChildren(...zones.map(value => h('option', { value }, ZONE_LABEL[value])));
      zone.value = keep;
      zone.disabled = zones.length === 1;
      fee.disabled = type.value === 'manual_review';
      if (type.value === 'manual_review') fee.value = '';
      feeHint.textContent = type.value === 'nairobi_direct' ? 'Required. Whole shillings.' : type.value === 'parcel' ? 'Leave blank to use the shop’s parcel fee (see Settings).' : 'No automatic fee: the shop confirms it with the customer.';
      pod.disabled = type.value !== 'nairobi_direct'; if (pod.disabled) pod.checked = false;
    };
    type.addEventListener('change', syncZones); syncZones();
    if (location) zone.value = location.zone;

    if (editing && location.approved) {
      approvedBox.replaceChildren(h('div', { class: location.modified ? 'callout' : 'note' },
        h('strong', null, location.modified ? 'Changed from the approved list' : 'Matches the approved list'), h('div', { class: 'small' }, `Approved: ${approvedLine(location.approved)}`),
        location.modified && manage ? h('div', { class: 'mt' }, h('button', { class: 'btn sm', type: 'button', onclick: async () => {
          if (!(await ui.confirm({ title: `Restore ${location.name}?`, message: `Fee, zone, delivery type and pay-on-delivery return to: ${approvedLine(location.approved)}.`, confirmLabel: 'Restore approved' }))) return;
          try { await MM.api('POST', `/api/admin/locations/${location._id}/restore-approved`); ui.toast('Approved settings restored.'); backdrop.close(); onDone(); } catch (err) { ui.showError(err, error); }
        } }, 'Restore approved settings')) : null));
    } else if (editing) approvedBox.replaceChildren(h('div', { class: 'note small' }, 'Added by you, so there is no approved version to compare with.'));

    const mapsLink = h('a', { href: '#', target: '_blank', rel: 'noopener noreferrer', hidden: true }, 'Check on Google Maps');
    const syncMap = () => { const ok = lat.value !== '' && lng.value !== '' && Number.isFinite(Number(lat.value)) && Number.isFinite(Number(lng.value)); mapsLink.hidden = !ok; if (ok) mapsLink.href = `https://www.google.com/maps?q=${Number(lat.value)},${Number(lng.value)}`; };
    [lat, lng].forEach(el => el.addEventListener('input', syncMap)); syncMap();

    const content = h('div', null, error, approvedBox, h('div', { class: editing ? 'mt' : '' }),
      h('div', { class: 'form-grid' },
        h('div', { class: 'full' }, ui.field({ label: 'Location name', control: name, hint: editing ? 'Renaming does not change how the location is identified at checkout.' : null })),
        ui.field({ label: 'Region', control: region }),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Also known as'), aliases.el),
        ui.field({ label: 'Delivery type', control: type }), ui.field({ label: 'Zone', control: zone }),
        h('div', { class: 'field' }, h('label', { for: 'dfee' }, 'Delivery fee (KSh)'), (fee.id = 'dfee', fee), feeHint),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Payment'), podLabel)),
      h('hr', { class: 'divider' }),
      h('h3', { class: 'mb' }, 'Map position (optional)'),
      h('p', { class: 'muted small mb' }, 'Used only when GPS matching is on. Coordinates count once you tick “verified” after checking them on the map.'),
      h('div', { class: 'form-grid' }, ui.field({ label: 'Latitude', control: lat }), ui.field({ label: 'Longitude', control: lng }),
        ui.field({ label: 'Match radius (km)', control: radius }), h('div', { class: 'field' }, h('span', { class: 'label' }, 'Verification'), h('label', { class: 'check' }, verified, 'Coordinates are verified'), mapsLink)),
      h('hr', { class: 'divider' }),
      h('label', { class: 'check' }, active, 'Available at checkout'));

    const backdrop = ui.modal({ title: editing ? `Edit ${location.name}` : 'Add delivery location', content, wide: true, actions: manage ? [
      { label: 'Cancel', onClick: close => close() },
      { label: editing ? 'Save changes' : 'Add location', kind: 'primary', onClick: async close => {
        error.hidden = true;
        const body = { name: name.value, region: region.value, aliases: aliases.get(), deliveryType: type.value, zone: zone.value, fee: fee.value === '' ? null : Number(fee.value), paymentOnDelivery: pod.checked,
          latitude: lat.value === '' ? null : Number(lat.value), longitude: lng.value === '' ? null : Number(lng.value), radiusKm: radius.value === '' ? null : Number(radius.value), coordinatesVerified: verified.checked, active: active.checked };
        if (editing) {
          const moves = [];
          const was = location.fee === null || location.fee === undefined ? null : location.fee;
          if (body.fee !== was) moves.push(`Fee: ${feeText(location)} → ${body.fee === null ? (type.value === 'manual_review' ? 'to be confirmed' : 'shop parcel fee') : MM.money(body.fee)}`);
          if (body.zone !== location.zone) moves.push(`Zone: ${ZONE_LABEL[location.zone]} → ${ZONE_LABEL[body.zone]}`);
          if (body.deliveryType !== location.deliveryType) moves.push(`Delivery type: ${TYPES[location.deliveryType]} → ${TYPES[body.deliveryType]}`);
          if (body.paymentOnDelivery !== !!location.paymentOnDelivery) moves.push(`Pay on delivery: ${location.paymentOnDelivery ? 'yes' : 'no'} → ${body.paymentOnDelivery ? 'yes' : 'no'}`);
          if (moves.length && !(await ui.confirm({ title: 'Change prices or payment rules?', message: `${moves.join('. ')}. This applies to new orders straight away.`, confirmLabel: 'Save changes' }))) return true;
        }
        try {
          if (editing) await MM.api('PATCH', `/api/admin/locations/${location._id}`, { body }); else await MM.api('POST', '/api/admin/locations', { body });
          close(); ui.toast(editing ? 'Location updated.' : 'Location added.'); onDone();
        } catch (err) { ui.showError(err, error); return true; }
      } }] : [{ label: 'Close', onClick: close => close() }] });
    return backdrop;
  }

  /* ---------- list ---------- */
  MM.route('/delivery', { title: 'Delivery', permission: 'delivery:read', async render(ctx) {
    const q = ctx.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const [summaryResult, dataResult] = await Promise.all([
      MM.api('GET', '/api/admin/locations/summary').then(data => ({ data }), error => ({ error })),
      MM.api('GET', '/api/admin/locations', { query: { page, limit: 25, q: q.q, zone: q.zone, deliveryType: q.deliveryType, active: q.active, modified: q.modified, verified: q.verified, sort: q.sort } }).then(data => ({ data }), error => ({ error }))
    ]);
    if (!dataResult.data) throw dataResult.error;
    const summary = summaryResult.data || { total: dataResult.data.pagination.total, active: 0, inactive: 0, modified: 0, custom: 0, verified: 0, missingFromApproved: 0, byZone: {} };
    const data = dataResult.data;
    const canManage = MM.session.can('delivery:manage');
    const selected = new Set();
    const filtered = q.q || q.zone || q.deliveryType || q.active || q.modified || q.verified;

    const search = h('input', { type: 'search', placeholder: 'Search locations or aliases', value: q.q || '', 'aria-label': 'Search locations', oninput: MM.debounce(() => MM.setQuery({ q: search.value.trim(), page: '' }), 350) });
    const select = (name, options, label) => h('select', { 'aria-label': label, value: q[name] || '', onchange: event => MM.setQuery({ [name]: event.target.value, page: '' }) }, options.map(([value, text]) => h('option', { value }, text)));
    const stat = (label, value, note, link) => h(link ? 'a' : 'div', { class: 'card stat', href: link }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), h('div', { class: 's' }, note));

    const bulkSlot = h('div');
    const drawBulk = () => {
      if (!canManage || !selected.size) return bulkSlot.replaceChildren();
      const run = (action, label) => h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        if (action === 'deactivate' && !(await ui.confirm({ title: `Hide ${selected.size} location${selected.size === 1 ? '' : 's'}?`, message: 'Customers will no longer be able to choose them at checkout.', confirmLabel: 'Hide', danger: true }))) return;
        try { const result = await MM.api('POST', '/api/admin/locations/bulk', { body: { ids: [...selected], action } }); ui.toast(`${label}: ${result.modified}.`); MM.render(); } catch (err) { ui.toast(err.message, 'bad'); }
      } }, label);
      bulkSlot.replaceChildren(h('div', { class: 'bulkbar' }, h('strong', null, `${selected.size} selected`), run('activate', 'Make available'), run('deactivate', 'Hide at checkout')));
    };
    const boxes = [];
    const all = h('input', { type: 'checkbox', 'aria-label': 'Select all on this page', onchange: () => boxes.forEach(box => { box.checked = all.checked; box.dispatchEvent(new Event('change')); }) });

    const rows = data.locations.map(location => {
      const box = h('input', { type: 'checkbox', 'aria-label': `Select ${location.name}`, onclick: event => event.stopPropagation(), onchange: () => { box.checked ? selected.add(location._id) : selected.delete(location._id); drawBulk(); } });
      boxes.push(box);
      return h('tr', { class: 'click', onclick: () => locationModal(location, () => MM.render()) },
        canManage ? h('td', { class: 'nolabel', onclick: event => event.stopPropagation() }, box) : null,
        h('td', { class: 'nolabel' }, h('span', { class: 'cell-main' }, location.name), location.modified ? [' ', ui.badge('Changed', 'warn')] : null, location.custom ? [' ', ui.badge('Added', 'info')] : null,
          h('div', { class: 'small muted' }, [location.region, ...(location.aliases || []).slice(0, 2)].filter(Boolean).join(' · '))),
        h('td', { 'data-label': 'Zone' }, ui.badge(ZONE_LABEL[location.zone] || location.zone, 'plain')),
        h('td', { 'data-label': 'Delivery' }, TYPES[location.deliveryType] || location.deliveryType),
        h('td', { 'data-label': 'Fee', class: 'num nowrap' }, feeText(location)),
        h('td', { 'data-label': 'Pay on delivery' }, location.deliveryType === 'nairobi_direct' && location.paymentOnDelivery ? ui.badge('Yes', 'ok') : h('span', { class: 'muted' }, 'No')),
        h('td', { 'data-label': 'GPS' }, gpsBadge(location)),
        h('td', { 'data-label': 'Status' }, location.active ? ui.badge('Available', 'ok') : ui.badge('Hidden', 'plain')));
    });

    const table = rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' },
      h('thead', null, h('tr', null, canManage ? h('th', null, all) : null, ['Location', 'Zone', 'Delivery', 'Fee', 'Pay on delivery', 'GPS', 'Status'].map((label, index) => h('th', { class: index === 3 ? 'num' : '' }, label)))), h('tbody', null, rows)))
      : ui.empty(filtered ? 'No locations match these filters' : 'No delivery locations yet', filtered ? 'Try clearing a filter.' : (canManage ? 'Add the standard Nairobi list or create locations one by one.' : ''));

    const importAction = async () => {
      if (!(await ui.confirm({ title: 'Add standard locations?', message: `This adds the ${summary.missingFromApproved} approved location${summary.missingFromApproved === 1 ? '' : 's'} this shop does not have yet. Existing locations and their fees are never changed.`, confirmLabel: 'Add locations' }))) return;
      try { const result = await MM.api('POST', '/api/admin/locations/import-standard'); ui.toast(`${result.added} location${result.added === 1 ? '' : 's'} added.`); MM.render(); } catch (err) { ui.toast(err.message, 'bad'); }
    };

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Store'), h('h1', null, 'Delivery'), h('p', null, 'Where you deliver, what it costs and how customers can pay. Changes apply to new orders straight away.')),
        canManage ? h('div', { class: 'actions' }, summary.missingFromApproved ? h('button', { class: 'btn', type: 'button', onclick: importAction }, 'Add standard locations') : null, h('button', { class: 'btn primary', type: 'button', onclick: () => locationModal(null, () => MM.render()) }, MM.icon('plus'), 'Add location')) : null),
      h('div', { class: 'grid cols-4 mb' },
        stat('Locations', summary.total, `${summary.active} available · ${summary.inactive} hidden`),
        stat('Changed from approved', summary.modified, 'price or payment rules', '#/delivery?modified=true'),
        stat('Added by you', summary.custom, 'not in the approved list'),
        stat('GPS verified', summary.verified, 'used for GPS matching', '#/delivery?verified=true')),
      h('div', { class: 'toolbar' }, h('div', { class: 'search' }, MM.icon('search'), search),
        select('zone', [['', 'All zones'], ...Object.keys({ ...summary.byZone, ...(q.zone ? { [q.zone]: 1 } : {}) }).map(zone => [zone, ZONE_LABEL[zone] || zone])], 'Zone'),
        select('deliveryType', [['', 'All delivery types'], ...Object.entries(TYPES)], 'Delivery type'),
        select('active', [['', 'Any status'], ['true', 'Available'], ['false', 'Hidden']], 'Status'),
        select('sort', [['', 'Name'], ['zone', 'Zone'], ['fee', 'Fee: low to high']], 'Sort'),
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(q.modified === 'true'), onclick: () => MM.setQuery({ modified: q.modified === 'true' ? '' : 'true', page: '' }) }, 'Changed from approved'),
        filtered ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => MM.go('/delivery') }, 'Clear filters') : null),
      h('div', { class: 'card' }, bulkSlot, table, ui.pager(data.pagination, next => MM.setQuery({ page: String(next) }))));
  } });
})();
