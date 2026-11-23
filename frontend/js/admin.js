// Minimal admin for delivery configuration. Access is checked by the server (ADMIN_TOKEN); nothing secret lives here.
(() => {
  const $ = selector => document.querySelector(selector);
  const TYPES = { nairobi_direct: 'Nairobi direct', parcel: 'Parcel / courier', manual_review: 'Manual review' };
  const DEFAULTS = { cbd: [0, 'nairobi_direct'], gikomba: [200, 'nairobi_direct'], ngara: [250, 'nairobi_direct'], close: [300, 'nairobi_direct'], mid: [400, 'nairobi_direct'], far: [500, 'nairobi_direct'], extended: [600, 'nairobi_direct'], excluded: [null, 'manual_review'], parcel: [null, 'parcel'] };
  let token = sessionStorage.getItem('mmLuxeAdminToken') || '', locations = [];
  const say = (text, error) => { const el = $('#adminMsg'); el.textContent = text; el.classList.toggle('error', !!error); };

  async function api(path, method = 'GET', body) {
    const response = await fetch(`/api/admin${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const message = response.status === 401 ? 'Your sign-in has expired. Please reconnect and try again.' : response.status === 403 ? 'You don’t have permission to make this change.' : response.status >= 500 ? 'We couldn’t complete that action just now. Please try again.' : (data.message || 'Please check your details and try again.'); throw new Error(message); }
    return data;
  }
  const num = value => (value === '' || value === null || value === undefined ? null : Number(value));
  const options = (map, current) => Object.entries(map).map(([key, label]) => `<option value="${key}" ${key === current ? 'selected' : ''}>${esc(label)}</option>`).join('');

  function renderLocations() {
    const q = normaliseText($('#adminFilter').value);
    $('#locationRows').innerHTML = locations.filter(l => !q || normaliseText([l.name, ...l.aliases, l.region].join(' ')).includes(q)).map(l => `<tr data-id="${l._id}">
      <td class="name-cell"><strong>${esc(l.name)}</strong><small>${esc(l.region)}${l.aliases.length ? ' · ' + esc(l.aliases.join(', ')) : ''}</small></td>
      <td><select data-f="zone">${options(ZONE_LABELS, l.zone)}</select></td>
      <td><select data-f="deliveryType">${options(TYPES, l.deliveryType)}</select></td>
      <td><input type="number" min="0" data-f="fee" value="${l.fee ?? ''}"></td>
      <td><input type="checkbox" data-f="paymentOnDelivery" ${l.paymentOnDelivery ? 'checked' : ''}></td>
      <td><input type="checkbox" data-f="active" ${l.active ? 'checked' : ''}></td>
      <td><input type="number" step="any" data-f="latitude" value="${l.latitude ?? ''}"></td>
      <td><input type="number" step="any" data-f="longitude" value="${l.longitude ?? ''}"></td>
      <td><input type="checkbox" data-f="coordinatesVerified" ${l.coordinatesVerified ? 'checked' : ''}></td>
      <td><input type="number" step="0.1" min="0.1" data-f="radiusKm" value="${l.radiusKm ?? ''}"></td>
      <td><button class="btn btn-outline" type="button" data-save>Save</button></td></tr>`).join('');
  }

  async function load() {
    try {
      const [locs, settings, orders] = await Promise.all([api('/locations'), api('/settings'), api('/orders')]);
      locations = locs.locations; renderLocations(); fillSettings(settings.settings); renderOrders(orders.orders);
      $('#adminApp').hidden = false; say('Connected.');
    } catch (error) { $('#adminApp').hidden = true; say(error.message || 'We couldn’t load the delivery settings. Please try again.', true); }
  }

  function fillSettings(s) { $('#stParcel').value = s.parcelFee ?? ''; $('#stAccuracy').value = s.gpsMaxAccuracyM; $('#stRadius').value = s.gpsDefaultRadiusKm; $('#stGps').checked = !!s.gpsMatchingEnabled; }
  function renderOrders(orders) {
    $('#orderList').innerHTML = orders.length ? orders.map(o => `<div class="admin-order"><strong>${esc(o.orderNumber)}</strong> · ${esc(new Date(o.createdAt).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' }))}<br>${esc(o.customer.name)} · ${esc(o.customer.phone)}<br>${esc(o.delivery.locationName || 'Location to confirm')} (${esc(o.delivery.estate)}, ${esc(o.delivery.street)})<br>${o.items.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}<br>${formatMoney(o.total)}${o.delivery.feePending ? ' + delivery' : ''} · ${esc(o.payment.method)} · ${esc(o.payment.status)}</div>`).join('') : '<p class="admin-msg">No orders yet.</p>';
  }

  $('#adminConnect').addEventListener('click', () => { token = $('#adminToken').value.trim(); sessionStorage.setItem('mmLuxeAdminToken', token); load(); });
  $('#adminFilter').addEventListener('input', renderLocations);
  document.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('selected', b === btn));
    document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
  }));

  $('#locationRows').addEventListener('click', async event => {
    const button = event.target.closest('[data-save]'); if (!button) return;
    const row = button.closest('tr'), body = {};
    row.querySelectorAll('[data-f]').forEach(el => { const f = el.dataset.f; body[f] = el.type === 'checkbox' ? el.checked : ['fee', 'latitude', 'longitude', 'radiusKm'].includes(f) ? num(el.value) : el.value; });
    try { const { location } = await api(`/locations/${row.dataset.id}`, 'PATCH', body); locations = locations.map(l => l._id === location._id ? location : l); say(`Saved ${location.name}.`); }
    catch (error) { say(error.message, true); }
  });

  $('#nlZone').addEventListener('change', () => { $('#nlFee').value = DEFAULTS[$('#nlZone').value][0] ?? ''; });
  $('#nlAdd').addEventListener('click', async () => {
    const zone = $('#nlZone').value, [, deliveryType] = DEFAULTS[zone];
    try {
      const { location } = await api('/locations', 'POST', { name: $('#nlName').value.trim(), aliases: $('#nlAliases').value, region: $('#nlRegion').value.trim(), zone, deliveryType, fee: num($('#nlFee').value), paymentOnDelivery: deliveryType === 'nairobi_direct' });
      locations.push(location); locations.sort((a, b) => a.name.localeCompare(b.name)); renderLocations(); say(`Added ${location.name}.`);
      ['#nlName', '#nlAliases', '#nlRegion'].forEach(id => { $(id).value = ''; });
    } catch (error) { say(error.message, true); }
  });

  $('#stSave').addEventListener('click', async () => {
    try { const { settings } = await api('/settings', 'PUT', { parcelFee: $('#stParcel').value, gpsMaxAccuracyM: $('#stAccuracy').value, gpsDefaultRadiusKm: $('#stRadius').value, gpsMatchingEnabled: $('#stGps').checked }); fillSettings(settings); say('Settings saved.'); }
    catch (error) { say(error.message, true); api('/settings').then(r => fillSettings(r.settings)).catch(() => {}); }
  });

  if (token) { $('#adminToken').value = token; load(); }
})();
