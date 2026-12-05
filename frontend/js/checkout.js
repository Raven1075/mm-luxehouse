// Checkout: customer details, delivery location (GPS / search / manual), payment rules, order placement, receipt.
// Prices and fees shown here are for display only. The server recalculates everything when the order is placed.
(() => {
  const LAST_ORDER_KEY = 'mmLuxeLastOrder';
  const GPS_MAX_ACCURACY_M = 1500;
  const $ = selector => document.querySelector(selector);
  const form = $('#checkoutForm'), summary = $('#checkoutSummary'), emptyState = $('#checkoutEmpty'), confirmation = $('#confirmation'), receipt = $('#receipt');
  const search = $('#locationSearch'), list = $('#locationList'), selectedBox = $('#selectedLocation'), locateStatus = $('#locateStatus'), locateButton = $('#useLocation');
  const paymentBox = $('#paymentOptions'), paymentNote = $('#paymentNote'), formError = $('#formError'), placeButton = $('#placeOrder');
  const mpesaDialog = $('#mpesaPhoneDialog'), mpesaPhoneForm = $('#mpesaPhoneForm'), mpesaPhoneInput = $('#mpesaPhoneInput'), mpesaPhoneError = $('#mpesaPhoneError');
  const state = { locations: [], location: null, source: null, gps: null, payment: null, paystackEnabled: false, loadFailed: false, offline: false, submitting: false, active: -1, matches: [], catalogueReady: !storefrontCatalogueLoading };
  const PAYMENT_LABELS = { pod: 'Pay on delivery', mpesa: 'M-Pesa (legacy order)', paystack: 'M-Pesa via Paystack' };
  const STATUS_LABELS = { pay_on_delivery: 'Due on delivery', pending: 'Awaiting payment', awaiting_delivery_confirmation: 'Awaiting delivery fee confirmation', paid: 'Paid', failed: 'Payment not completed' };

  const feeText = loc => loc.fee === 0 ? 'Free' : typeof loc.fee === 'number' ? formatMoney(loc.fee) : 'Fee to be confirmed';
  const subtotal = () => cartSubtotal();
  const deliveryFee = () => (state.location && typeof state.location.fee === 'number' ? state.location.fee : 0);
  const feePending = () => !state.location || state.location.fee === null;
  const allowedPayments = () => {
    const methods = [];
    if (state.paystackEnabled && state.location && typeof state.location.fee === 'number') methods.push('paystack');
    if (state.location && state.location.deliveryType === 'nairobi_direct' && state.location.paymentOnDelivery) methods.unshift('pod');
    return methods;
  };
  const setStatus = (html, tone = '') => { locateStatus.className = `locate-status ${tone}`; locateStatus.innerHTML = html; };

  /* ---------- Order summary ---------- */
  function renderSummary() {
    // products.js fetches the live catalogue asynchronously. Until it finishes,
    // an empty product array means 'still loading', not 'product unavailable'.
    if (!state.catalogueReady) {
      $('#summaryItems').innerHTML = '<p class="checkout-summary-loading" role="status">Checking your bag…</p>';
      $('#sumSubtotal').textContent = 'Checking…';
      $('#sumDelivery').textContent = !state.location ? 'Choose a location' : state.location.fee === 0 ? 'Free' : feePending() ? 'To be confirmed' : formatMoney(state.location.fee);
      $('#sumTotal').textContent = 'Checking bag…';
      document.querySelectorAll('[data-summary-total]').forEach(el => { el.textContent = 'Checking bag…'; });
      placeButton.disabled = true;
      return;
    }
    const resolved = cart.map(item => ({ source: item, result: resolveCartItem(item, getProductById) }));
    const invalid = resolved.filter(row => !row.result.valid);
    const validLines = resolved.filter(row => row.result.valid).map(row => row.result);
    const warning = invalid.length
      ? `<div class="checkout-cart-warning" role="alert"><strong>Some items need attention.</strong><ul>${invalid.map(row => `<li>${esc(row.result.reason)}</li>`).join('')}</ul><p>Remove the affected item from your bag or return to the product page and select its options again. Your order cannot be placed until every item is valid.</p></div>`
      : '';
    const rows = validLines.map(line => `<div class="summary-row"><img src="${esc(line.product.image)}" alt=""><div><h4>${esc(line.product.name)}</h4><p>${esc(line.item.color)}${line.item.variant ? ` · ${esc(line.item.variant)}` : ''}</p><p>${line.item.qty} × ${formatMoney(line.unitPrice)}</p></div><strong>${formatMoney(line.lineTotal)}</strong></div>`).join('');
    $('#summaryItems').innerHTML = warning + rows;
    const validSubtotal = validLines.reduce((sum, line) => sum + line.lineTotal, 0);
    $('#sumSubtotal').textContent = invalid.length ? `${formatMoney(validSubtotal)} · review bag` : formatMoney(validSubtotal);
    $('#sumDelivery').textContent = !state.location ? 'Choose a location' : state.location.fee === 0 ? 'Free' : feePending() ? 'To be confirmed' : formatMoney(state.location.fee);
    const total = invalid.length ? 'Review bag items' : `${formatMoney(validSubtotal + deliveryFee())}${feePending() ? ' + delivery' : ''}`;
    $('#sumTotal').textContent = total;
    document.querySelectorAll('[data-summary-total]').forEach(el => { el.textContent = total; });
    placeButton.disabled = invalid.length > 0 || state.loadFailed || state.offline || state.submitting;
    if (invalid.length) showFormError('Please review the highlighted bag items before placing your order.');
    else if (formError.textContent.includes('bag items')) formError.hidden = true;
  }

  /* ---------- Selected location card ---------- */
  function renderSelected() {
    const loc = state.location;
    selectedBox.hidden = !loc;
    if (!loc) return;
    const note = state.source === 'gps' ? 'Suggested from your location. Please check this is your area; choose another if it is not right.'
      : loc.deliveryType === 'parcel' ? 'Delivered by courier outside Nairobi.'
      : loc.deliveryType === 'manual_review' ? 'Outside our Nairobi delivery zones. We’ll confirm delivery with you.' : '';
    selectedBox.innerHTML = `<div><strong>${esc(loc.name)}</strong><span>${esc(feeText(loc))}</span>${note ? `<small>${esc(note)}</small>` : ''}</div><button type="button" class="text-button" data-clear-location>Change</button>`;
  }

  /* ---------- Payment options follow the delivery method ---------- */
  function renderPayments() {
    const allowed = allowedPayments();
    if (!allowed.includes(state.payment)) state.payment = allowed.length === 1 ? allowed[0] : null;
    const loc = state.location;
    const podReason = !loc ? 'Choose a listed delivery area to pay on delivery.' : loc.deliveryType === 'parcel' ? 'Not available for parcel delivery.' : 'Not available for this destination.';
    const options = [
      ['pod', 'Pay on delivery', 'Pay when your order arrives.'],
      ['paystack', 'M-Pesa', 'A secure M-Pesa payment prompt will be sent to your phone.']
    ];
    paymentBox.innerHTML = options.map(([id, title, text]) => {
      const enabled = allowed.includes(id);
      return `<label class="payment-option ${state.payment === id ? 'selected' : ''} ${enabled ? '' : 'disabled'}"><input type="radio" name="payment" value="${id}" ${state.payment === id ? 'checked' : ''} ${enabled ? '' : 'disabled'}>${id === 'paystack' ? '<span class="payment-brand-icon mpesa-mark" aria-hidden="true"><svg viewBox="0 0 32 32"><rect x="1" y="1" width="30" height="30" rx="7"/><path d="M8 23V9h3.2l4.8 7.1L20.8 9H24v14h-3.2v-8.5L16 21l-4.8-6.5V23z"/></svg></span>' : ''}<span><strong>${title}</strong><small>${esc(enabled ? text : podReason)}</small></span></label>`;
    }).join('');
    paymentNote.textContent = !loc ? 'Choose a listed delivery area to confirm the delivery fee and enable online M-Pesa. For unlisted areas, contact us to confirm delivery.'
      : loc.fee === null ? 'We must confirm the delivery fee before requesting an M-Pesa payment.'
      : !state.paystackEnabled ? 'Online M-Pesa is temporarily unavailable. Please contact us on WhatsApp.'
      : loc.deliveryType === 'parcel' ? 'Pay securely by M-Pesa before parcel dispatch.' : '';
  }

  const renderAll = () => { renderSelected(); renderPayments(); renderSummary(); };

  function haversineKm(lat1, lon1, lat2, lon2) {
    const rad = d => d * Math.PI / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function matchFallbackGps({ latitude, longitude, accuracy }) {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return { status: 'invalid' };
    if (Number.isFinite(accuracy) && accuracy > GPS_MAX_ACCURACY_M) return { status: 'inaccurate', accuracy };

    const fallbackLocations = (window.DELIVERY_FALLBACK || [])
      .map(location => {
        const coords = (window.DELIVERY_FALLBACK_GPS || {})[location.slug];
        if (!coords || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) return null;
        const km = haversineKm(latitude, longitude, coords.latitude, coords.longitude);
        if (km > (coords.radiusKm || 3)) return null;
        return { ...location, distanceKm: +km.toFixed(2), latitude: coords.latitude, longitude: coords.longitude, radiusKm: coords.radiusKm || 3 };
      })
      .filter(Boolean)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    if (!fallbackLocations.length) return { status: 'outside_coverage' };
    const best = fallbackLocations[0];
    const rivals = fallbackLocations.slice(1).filter(candidate => candidate.distanceKm - best.distanceKm < 0.75 && (candidate.fee !== best.fee || candidate.deliveryType !== best.deliveryType));
    if (rivals.length) {
      return { status: 'ambiguous', candidates: [best, ...rivals].slice(0, 4).map(candidate => ({ ...candidate, distanceKm: +candidate.distanceKm.toFixed(2) })) };
    }
    return { status: 'matched', location: best, distanceKm: +best.distanceKm.toFixed(2) };
  }

  /* ---------- Location search (names and aliases, no fuzzy matching) ---------- */
  function findMatches(query) {
    const q = normaliseText(query);
    if (q.length < 2) return [];
    return state.locations.map(loc => {
      const names = [loc.name, ...loc.aliases].map(normaliseText);
      const score = names.some(n => n === q) ? 4 : names.some(n => n.startsWith(q)) ? 3 : names.some(n => n.split(' ').some(word => word.startsWith(q))) ? 2 : names.some(n => n.includes(q)) ? 1 : 0;
      return { loc, score };
    }).filter(x => x.score).sort((a, b) => b.score - a.score || a.loc.name.localeCompare(b.loc.name)).slice(0, 8).map(x => x.loc);
  }

  function closeList() { list.hidden = true; search.setAttribute('aria-expanded', 'false'); search.removeAttribute('aria-activedescendant'); state.active = -1; }
  function renderList() {
    const query = search.value.trim();
    if (normaliseText(query).length < 2) { closeList(); return; }
    state.matches = findMatches(query); state.active = -1;
    list.innerHTML = state.matches.length
      ? state.matches.map((loc, i) => `<li role="option" id="loc-${i}" data-index="${i}"><strong>${esc(loc.name)}</strong><small>${esc(feeText(loc))}</small></li>`).join('')
      : `<li class="location-empty">No area called “${esc(query)}” in our list. Enter your address below and we’ll confirm the delivery fee with you.</li>`;
    list.hidden = false; search.setAttribute('aria-expanded', 'true');
  }
  function highlight(index) {
    state.active = index;
    list.querySelectorAll('[role=option]').forEach((el, i) => el.setAttribute('aria-selected', String(i === index)));
    if (index >= 0) { search.setAttribute('aria-activedescendant', `loc-${index}`); list.querySelector(`#loc-${index}`)?.scrollIntoView({ block: 'nearest' }); }
  }

  function chooseLocation(loc, source) {
    state.location = loc; state.source = source;
    if (source !== 'gps') state.gps = null;
    search.value = ''; closeList(); clearError('location');
    const estate = form.elements.estate;
    if (!estate.value.trim() || estate.dataset.auto === '1') { estate.value = loc.name; estate.dataset.auto = '1'; clearError('estate'); }
    renderAll();
  }
  const clearLocation = () => { state.location = null; state.source = null; state.gps = null; renderAll(); search.focus(); };

  search.addEventListener('input', renderList);
  search.addEventListener('focus', renderList);
  search.addEventListener('blur', () => setTimeout(closeList, 120));
  search.addEventListener('keydown', event => {
    if (list.hidden || !state.matches.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); highlight((state.active + 1) % state.matches.length); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); highlight((state.active - 1 + state.matches.length) % state.matches.length); }
    else if (event.key === 'Enter' && state.active >= 0) { event.preventDefault(); chooseLocation(state.matches[state.active], 'search'); }
    else if (event.key === 'Escape') closeList();
  });
  list.addEventListener('mousedown', event => {
    event.preventDefault();
    const option = event.target.closest('[data-index]');
    if (option) chooseLocation(state.matches[Number(option.dataset.index)], 'search');
  });
  selectedBox.addEventListener('click', event => { if (event.target.closest('[data-clear-location]')) clearLocation(); });
  form.elements.estate.addEventListener('input', event => { delete event.target.dataset.auto; });

  /* ---------- GPS detection (optional) ---------- */
  function useMyLocation() {
    if (!window.isSecureContext && location.hostname !== 'localhost') {
      setStatus('Location needs a secure HTTPS connection. Open the secure site address, or search for your area instead.', 'warn'); return;
    }
    if (!navigator.geolocation) { setStatus('Location services are unavailable in this browser. Search for your area instead.', 'warn'); return; }
    locateButton.disabled = true; setStatus('Requesting location permission…');
    navigator.geolocation.getCurrentPosition(async position => {
      const { latitude, longitude, accuracy } = position.coords;
      if (![latitude, longitude, accuracy].every(Number.isFinite)) {
        locateButton.disabled = false; setStatus('Your device returned an invalid location. Try again or search for your area.', 'warn'); return;
      }
      if (accuracy > GPS_MAX_ACCURACY_M) {
        locateButton.disabled = false; state.gps = null;
        setStatus(`Your location reading is too imprecise (about ${Math.round(accuracy)} m). Turn on device location and try again outdoors, or search for your area.`, 'warn'); return;
      }
      state.gps = { latitude, longitude, accuracy: Math.round(accuracy) };
      setStatus('Location found. Identifying your delivery area…');
      try {
        const endpoint = new URL('/api/delivery/match-gps', window.MM_CONFIG.apiBase);
        const response = await fetch(endpoint.href, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(state.gps) });
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.status === 'unavailable') handleMatch(matchFallbackGps(state.gps));
        else handleMatch(result || { status: 'outside_coverage' });
      } catch {
        handleMatch(matchFallbackGps(state.gps));
      } finally { locateButton.disabled = false; }
    }, error => {
      locateButton.disabled = false;
      const messages = {
        1: 'Location permission was denied. In your browser site settings, allow Location for this website, then try again.',
        2: 'Your device could not determine your location. Turn on Location/GPS, check device location permission for your browser, and try again.',
        3: 'Location request timed out. Move near a window or outdoors, turn on precise location, and try again.'
      };
      setStatus(messages[error.code] || 'We couldn’t read your location. Check browser and device location settings, or search for your area.', 'warn');
    }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 10000 });
  }

  function handleMatch(result) {
    const lookup = slug => state.locations.find(l => l.slug === slug);
    if (result.status === 'matched' && lookup(result.location.slug)) {
      chooseLocation(lookup(result.location.slug), 'gps');
      setStatus(`Detected: ${esc(result.location.name)}.`, 'ok');
    } else if (result.status === 'ambiguous') {
      setStatus(`We found a few areas near you. Which is yours?<span class="gps-choices">${result.candidates.filter(c => lookup(c.slug)).map(c => `<button type="button" class="filter-chip" data-gps-pick="${esc(c.slug)}">${esc(c.name)}</button>`).join('')}</span>`);
    } else if (result.status === 'outside_coverage') {
      setStatus('We couldn’t match your location to a delivery area. Search for your area or enter your address below.', 'warn');
    } else if (result.status === 'inaccurate') {
      state.gps = null; setStatus('Your location reading is too imprecise. Try again outdoors, or search for your area.', 'warn');
    } else if (result.status === 'invalid') {
      state.gps = null; setStatus('That location doesn’t look right. Search for your area instead.', 'warn');
    } else {
      setStatus('Your location was saved with this order. Automatic area matching isn’t switched on yet, so please search for your area below.');
    }
  }
  locateButton.addEventListener('click', useMyLocation);
  locateStatus.addEventListener('click', event => {
    const pick = event.target.closest('[data-gps-pick]');
    if (!pick) return;
    chooseLocation(state.locations.find(l => l.slug === pick.dataset.gpsPick), 'gps');
    setStatus(`Selected: ${esc(state.location.name)}.`, 'ok');
  });

  /* ---------- Payment ---------- */
  paymentBox.addEventListener('change', event => { state.payment = event.target.value; clearError('payment'); renderPayments(); });

  /* ---------- Validation and submit ---------- */
  function showError(name, message) {
    const el = document.querySelector(`[data-error-for="${name}"]`);
    if (!el) return;
    el.textContent = message; el.closest('.field, .checkout-block')?.classList.add('invalid');
    el.closest('.field')?.querySelector('input,textarea')?.setAttribute('aria-invalid', 'true');
  }
  function clearError(name) {
    const el = document.querySelector(`[data-error-for="${name}"]`);
    if (!el) return;
    el.textContent = ''; el.closest('.field, .checkout-block')?.classList.remove('invalid');
    el.closest('.field')?.querySelector('input,textarea')?.removeAttribute('aria-invalid');
  }
  const clearAllErrors = () => { document.querySelectorAll('[data-error-for]').forEach(el => clearError(el.dataset.errorFor)); formError.hidden = true; };
  form.addEventListener('input', event => { if (event.target.name) clearError(event.target.name); });

  function validate() {
    const f = form.elements, errors = {};
    if (f.name.value.trim().length < 2) errors.name = 'Enter your full name.';
    if (!normalisePhone(f.phone.value)) errors.phone = 'Enter a valid Kenyan phone number, for example 0712 345 678.';
    if (f.email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.value.trim())) errors.email = 'Enter a valid email address or leave it blank.';
    if (!allowedPayments().includes(state.payment)) errors.payment = 'Choose a payment method.';
    return errors;
  }

  function applyErrors(errors) {
    Object.entries(errors).forEach(([name, message]) => name === 'items' ? showFormError(message) : showError(name, message));
    const first = Object.keys(errors).find(name => form.elements[name] && typeof form.elements[name].focus === 'function');
    if (first) form.elements[first].focus();
    else if (errors.payment) paymentBox.scrollIntoView({ block: 'center' });
  }
  function showFormError(message) { formError.textContent = message; formError.hidden = false; }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (state.submitting) return;
    clearAllErrors();
    if (!state.catalogueReady) { showFormError('Please wait while we check your bag, then try again.'); return; }
    const cartChecks = cart.map(item => resolveCartItem(item, getProductById));
    if (!cart.length || cartChecks.some(line => !line.valid)) { renderSummary(); showFormError('Your bag contains an item that needs attention. Please correct it before placing your order.'); return; }
    const errors = validate();
    if (Object.keys(errors).length) { applyErrors(errors); return; }
    if (state.payment === 'paystack') {
      mpesaPhoneInput.value = form.elements.phone.value;
      mpesaPhoneError.textContent = '';
      if (!mpesaDialog.open) mpesaDialog.showModal();
      mpesaPhoneInput.focus();
      return;
    }
    submitOrder(null);
  });

  mpesaPhoneForm.addEventListener('submit', event => {
    event.preventDefault();
    const paymentPhone = normalisePhone(mpesaPhoneInput.value);
    if (!paymentPhone) {
      mpesaPhoneError.textContent = 'Enter a valid Kenyan M-Pesa number, for example 0712 345 678.';
      mpesaPhoneInput.setAttribute('aria-invalid', 'true');
      mpesaPhoneInput.focus();
      return;
    }
    mpesaPhoneError.textContent = '';
    mpesaPhoneInput.removeAttribute('aria-invalid');
    mpesaDialog.close();
    submitOrder(paymentPhone);
  });
  $('#cancelMpesaPhone').addEventListener('click', () => mpesaDialog.close());

  async function submitOrder(paymentPhone) {
    if (state.submitting) return;
    const f = form.elements;
    const cartChecks = cart.map(item => resolveCartItem(item, getProductById));
    state.submitting = true; placeButton.disabled = true; placeButton.setAttribute('aria-busy', 'true'); placeButton.classList.add('is-processing'); placeButton.innerHTML = '<span class="order-spinner" aria-hidden="true"></span> Processing order…'; formError.hidden = true;
    try {
      const response = await fetch(window.MM_CONFIG.apiUrl('/api/orders'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cartChecks.map(line => ({ id: line.item.id, color: line.item.color, variant: line.item.variant, qty: line.item.qty })),
          customer: { name: f.name.value, phone: f.phone.value, email: f.email.value },
          delivery: { locationId: state.location ? state.location.slug : null, source: state.source, estate: f.estate.value, street: f.street.value, landmark: f.landmark.value, instructions: f.instructions.value, gps: state.gps },
          paymentMethod: state.payment,
          ...(paymentPhone ? { paymentPhone } : {}),
          // Submitting Place Order is the customer’s explicit acceptance of the linked terms.
          termsAccepted: true,
          expectedTotal: cartChecks.reduce((sum, line) => sum + line.lineTotal, 0) + deliveryFee()
        })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 201) {
        if (data.paymentInstruction) data.order.paymentInstruction = data.paymentInstruction;
        if (data.order.payment?.method === 'paystack' && data.order.payment?.status !== 'paid') {
          showPaymentPending(data.order);
          if (data.order.payment?.status !== 'failed') monitorPaystackPayment(data.order);
        } else {
          showConfirmation(data.order);
        }
        return;
      }
      if (response.status === 400 && data.errors) applyErrors(data.errors);
      else if (response.status === 409 && data.error === 'price_changed') { await loadLocations(); showFormError(`${data.message} The new total is ${formatMoney(data.quote.total)}${data.quote.feePending ? ' plus delivery' : ''}.`); }
      else showFormError(data.message || 'We couldn’t place your order. Please try again.');
    } catch { showFormError('We couldn’t reach the server. Check your connection and try again.'); }
    finally { state.submitting = false; placeButton.removeAttribute('aria-busy'); placeButton.classList.remove('is-processing'); placeButton.innerHTML = 'Place order <span>↗</span>'; renderSummary(); }
  }

  /* ---------- Confirmation and receipt ---------- */
  const paymentText = order => order.payment.method === 'pod'
    ? `Pay when your order arrives. We’ll call you on ${order.customer.phone} to confirm delivery.`
    : order.payment.method === 'paystack'
      ? order.payment.status === 'paid' ? 'Your M-Pesa payment has been confirmed. Thank you for shopping with us.'
        : order.payment.status === 'failed' ? 'The M-Pesa payment was not completed. Contact us with your order number if you need help.'
        : (order.paymentInstruction || 'Check your phone for the M-Pesa prompt and approve the payment. Keep this page open while we confirm it.')
      : order.delivery.feePending ? `We’ll contact you on ${order.customer.phone} to confirm the delivery fee. You’ll pay by M-Pesa once it’s agreed.`
      : `We’ll send M-Pesa payment details to ${order.customer.phone}. Your order is prepared once payment is received.`;

  function showPaymentPending(order, timedOut = false) {
    sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
    if (cart.length) { cart = []; saveCart(); }
    form.hidden = true; summary.hidden = true; emptyState.hidden = true;
    const failed = order.payment?.status === 'failed';
    const first = esc((order.customer?.name || 'Customer').split(' ')[0]);
    const message = failed
      ? 'The M-Pesa payment was not completed. You can try again using the same order.'
      : timedOut
        ? 'We have not received a final payment result yet. Check your phone. Use the button below to check again; if the previous attempt failed, a new prompt can be requested.'
        : (order.paymentInstruction || 'Check your phone for the M-Pesa prompt and approve the payment. Your order will be confirmed only after payment is verified.');
    confirmation.innerHTML = `<p class="eyebrow">${failed ? 'PAYMENT NOT COMPLETED' : 'PAYMENT PENDING'}</p><h2>${failed ? 'Payment unsuccessful' : `Payment in progress, ${first}.`}</h2><p class="confirm-number">Order number <strong>${esc(order.orderNumber)}</strong></p><p class="confirm-text">${esc(message)}</p>`
      + `<div class="confirm-total"><span>Amount due</span><strong>${formatMoney(order.total)}</strong></div>`
      + `<div class="confirm-actions"><button type="button" class="btn btn-primary" id="paymentStatusAction">${failed ? 'Retry M-Pesa' : 'Check payment status'}</button><a class="btn btn-outline" href="products.html" id="keepShopping">Continue shopping</a></div>`
      + `<p class="confirm-text" id="paymentActionFeedback" role="status" aria-live="polite"></p>`
      + `<a class="card-link" target="_blank" rel="noopener" href="https://wa.me/254790056640?text=${encodeURIComponent(`Hello M&M Luxe House, I need help with order ${order.orderNumber}.`)}">Get help with this payment</a>`;
    confirmation.hidden = false;
    receipt.innerHTML = receiptHtml(order);
    window.scrollTo({ top: 0 });
    $('#paymentStatusAction').addEventListener('click', () => reconcileOrRetryPayment(order));
    $('#keepShopping').addEventListener('click', () => sessionStorage.removeItem(LAST_ORDER_KEY));
  }

  async function reconcileOrRetryPayment(order) {
    const button = $('#paymentStatusAction');
    const feedback = $('#paymentActionFeedback');
    if (!button || button.disabled) return;
    button.disabled = true;
    button.textContent = 'Checking…';
    if (feedback) feedback.textContent = '';
    try {
      const url = window.MM_CONFIG.apiUrl(`/api/orders/payment-retry/${encodeURIComponent(order.orderNumber)}`);
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: order.customer.phone })
      });
      const data = await response.json().catch(() => ({}));
      if (data.paymentStatus === 'paid') {
        order.payment.status = 'paid';
        showConfirmation(order);
        return;
      }
      if (data.paymentStatus === 'pending' && response.status === 202) {
        order.payment.status = 'pending';
        order.paymentInstruction = data.paymentInstruction || data.message || 'Check your phone for the M-Pesa prompt.';
        sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
        showPaymentPending(order);
        monitorPaystackPayment(order);
        return;
      }
      if (data.paymentStatus === 'pending') {
        order.payment.status = 'pending';
        order.paymentInstruction = data.message || 'The previous payment is still processing. Check again shortly.';
        showPaymentPending(order, true);
        monitorPaystackPayment(order);
        return;
      }
      if (response.status === 502 || data.paymentStatus === 'failed') {
        order.payment.status = 'failed';
        order.payment.failureReason = data.message || 'Payment was not completed.';
        sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
        showPaymentPending(order);
        return;
      }
      if (feedback) feedback.textContent = data.message || 'We could not check the payment. Please try again.';
      button.textContent = order.payment.status === 'failed' ? 'Retry M-Pesa' : 'Check payment status';
    } catch (_) {
      if (feedback) feedback.textContent = 'Could not reach the payment server. Check your connection and try again.';
      button.textContent = order.payment.status === 'failed' ? 'Retry M-Pesa' : 'Check payment status';
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  }

  function showConfirmation(order) {
    sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
    if (cart.length) { cart = []; saveCart(); }
    form.hidden = true; summary.hidden = true; emptyState.hidden = true;
    const first = esc(order.customer.name.split(' ')[0]);
    confirmation.innerHTML = `<p class="eyebrow">ORDER RECEIVED</p><h2>Thank you, ${first}.</h2><p class="confirm-number">Order number <strong>${esc(order.orderNumber)}</strong></p><p class="confirm-text">${esc(paymentText(order))}</p>`
      + `<div class="confirm-total"><span>Order total</span><strong>${formatMoney(order.total)}${order.delivery.feePending ? ' + delivery' : ''}</strong></div>`
      + `<div class="confirm-actions"><button type="button" class="btn btn-primary" id="printReceipt">Print receipt <span>↗</span></button><a class="btn btn-outline" href="products.html" id="keepShopping">Continue shopping <span>↗</span></a></div>`
      + `<div class="confirm-contact-actions" aria-label="Order support actions">`
      + `<a class="btn btn-primary" href="track-order.html">Track this order <span aria-hidden="true">→</span></a>`
      + `<a class="btn btn-outline btn-whatsapp" target="_blank" rel="noopener" href="https://wa.me/254790056640?text=${encodeURIComponent(`Hello M&M Luxe House, my order number is ${order.orderNumber}.`)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.04 2C6.58 2 2.15 6.4 2.15 11.83c0 1.74.46 3.44 1.34 4.94L2 22l5.39-1.41a10 10 0 0 0 4.65 1.18h.01c5.46 0 9.89-4.4 9.89-9.83C21.94 6.4 17.5 2 12.04 2zm5.76 13.9c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.12.11-1.81-.11-.41-.14-.95-.31-1.63-.61-2.87-1.24-4.74-4.13-4.88-4.32-.14-.19-1.15-1.53-1.15-2.92s.73-2.07 1-2.35c.24-.28.64-.41 1.02-.41.12 0 .23 0 .33.01.3.01.44.03.64.49.24.57.82 1.99.89 2.13.07.14.12.31.02.5-.09.19-.14.31-.28.48-.14.17-.29.37-.42.5-.14.14-.28.29-.12.56.16.27.71 1.17 1.52 1.89 1.05.93 1.93 1.22 2.2 1.36.28.14.37.1.53-.09.16-.19.7-.81.88-1.09.19-.28.37-.23.62-.14.26.1 1.63.77 1.91.91.26.14.44.21.53.33.09.12.09.68-.15 1.36z"/></svg>Message us</a>`
      + `</div>`;
    confirmation.hidden = false;
    receipt.innerHTML = receiptHtml(order);
    window.scrollTo({ top: 0 });
    $('#printReceipt').addEventListener('click', () => printReceipt(order));
    $('#keepShopping').addEventListener('click', () => sessionStorage.removeItem(LAST_ORDER_KEY));
  }

  const activePaymentMonitors = new Set();
  async function monitorPaystackPayment(order) {
    if (activePaymentMonitors.has(order.orderNumber)) return;
    activePaymentMonitors.add(order.orderNumber);
    const started = Date.now();
    try {
      while (Date.now() - started < 210000 && document.visibilityState !== 'unloaded') {
        await new Promise(resolve => setTimeout(resolve, 5000));
        try {
          const url = window.MM_CONFIG.apiUrl(`/api/orders/payment-status/${encodeURIComponent(order.orderNumber)}?phone=${encodeURIComponent(order.customer.phone)}`);
          const response = await fetch(url, { cache: 'no-store' });
          if (!response.ok) continue;
          const data = await response.json();
          if (data.paymentStatus === 'paid') {
            order.payment.status = 'paid';
            showConfirmation(order);
            return;
          }
          if (data.paymentStatus === 'failed') {
            order.payment.status = 'failed';
            showPaymentPending(order);
            return;
          }
        } catch (_) { /* Keep pending; webhook or another status check may confirm later. */ }
      }
      if (order.payment.status === 'pending') showPaymentPending(order, true);
    } finally {
      activePaymentMonitors.delete(order.orderNumber);
    }
  }

  function receiptHtml(order) {
    const d = order.delivery;
    const address = [d.street, d.estate].filter(Boolean).join(', ') + (d.landmark ? `, near ${d.landmark}` : '');
    const when = new Date(order.createdAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' });
    return `<header class="receipt-head"><img src="assets/images/mm-luxe-house-logo.png" alt="M&M Luxe House"><div><h1>M&amp;M Luxe House</h1><p>Timeless style. Modern technology.</p><p>Calls &amp; WhatsApp +254 790 056 640</p></div></header>`
      + `<div class="receipt-meta"><div><span>Receipt no.</span><strong>${esc(order.orderNumber)}</strong></div><div><span>Date</span><strong>${esc(when)}</strong></div></div>`
      + `<div class="receipt-cols"><div><span>Customer</span><strong>${esc(order.customer.name)}</strong><p>${esc(order.customer.phone)}</p></div><div><span>Delivery to</span><strong>${esc(d.locationName || 'Location to be confirmed')}</strong><p>${esc(address)}</p>${d.instructions ? `<p>${esc(d.instructions)}</p>` : ''}</div></div>`
      + `<table class="receipt-table"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${order.items.map(i => `<tr><td>${esc(i.name)}<small>${esc(i.color)} · ${esc(i.variant || i.model || 'Standard')}</small></td><td>${i.qty}</td><td>${formatMoney(i.unitPrice)}</td><td>${formatMoney(i.lineTotal)}</td></tr>`).join('')}</tbody></table>`
      + `<div class="receipt-totals"><div><span>Subtotal</span><span>${formatMoney(order.subtotal)}</span></div><div><span>Delivery fee</span><span>${d.feePending ? 'To be confirmed' : d.fee === 0 ? 'Free' : formatMoney(d.fee)}</span></div><div class="grand"><span>Grand total</span><span>${formatMoney(order.total)}${d.feePending ? ' + delivery' : ''}</span></div></div>`
      + `<div class="receipt-meta"><div><span>Payment method</span><strong>${esc(PAYMENT_LABELS[order.payment.method])}</strong></div><div><span>Payment status</span><strong>${esc(STATUS_LABELS[order.payment.status] || order.payment.status)}</strong></div></div>`
      + `<p class="receipt-foot">Thank you for shopping with M&amp;M Luxe House.</p>`;
  }

  function printReceipt(order) {
    const original = document.title;
    document.title = `Receipt ${order.orderNumber}`;
    window.addEventListener('afterprint', () => { document.title = original; }, { once: true });
    window.print();
  }

  /* ---------- Start ---------- */
  async function loadLocations() {
    try {
      const [response, paymentConfigResponse] = await Promise.all([
        fetch(window.MM_CONFIG.apiUrl('/api/delivery/locations'), { cache: 'no-store' }),
        fetch(window.MM_CONFIG.apiUrl('/api/orders/payment-config'), { cache: 'no-store' }).catch(() => null)
      ]);
      if (!response.ok) throw new Error('unavailable');
      const payload = await response.json();
      if (paymentConfigResponse?.ok) { const config = await paymentConfigResponse.json(); state.paystackEnabled = config.mpesaOnlineEnabled === true; }
      if (!Array.isArray(payload.locations) || payload.locations.length === 0) throw new Error('No delivery locations returned');
      state.locations = payload.locations;
      state.loadFailed = false; state.offline = false; clearError('location');
      if (state.location) state.location = state.locations.find(l => l.slug === state.location.slug) || null;   // pick up changed fees
    } catch {
      state.paystackEnabled = false;
      if (Array.isArray(window.DELIVERY_FALLBACK)) {
        // Server unreachable: keep search usable with the standard list, but orders need the server.
        state.locations = window.DELIVERY_FALLBACK; state.loadFailed = false; state.offline = true;
        showFormError('We can’t reach the ordering server, so these are standard rates and orders can’t be placed yet. Start the server (npm start) and refresh.');
      } else {
        state.loadFailed = true;
        showError('location', 'Delivery areas couldn’t be loaded. Refresh the page, or message us on WhatsApp to order.');
      }
    }
    locateButton.disabled = state.loadFailed; search.disabled = state.loadFailed;
    renderAll();
  }

  function init() {
    const desktop = window.matchMedia('(min-width: 901px)');
    const details = summary.querySelector('details');
    const syncSummary = () => { if (desktop.matches) details.open = true; };
    syncSummary(); desktop.addEventListener('change', syncSummary);
    summary.querySelector('summary').addEventListener('click', event => { if (desktop.matches) event.preventDefault(); });

    let last = null;
    try { last = JSON.parse(sessionStorage.getItem(LAST_ORDER_KEY) || 'null'); } catch { last = null; }
    if (!cart.length && last) {
      if (last.payment?.method === 'paystack' && last.payment.status !== 'paid') {
        showPaymentPending(last);
        if (last.payment.status !== 'failed') monitorPaystackPayment(last);
      } else {
        showConfirmation(last);
      }
      return;
    }
    if (cart.length && last) sessionStorage.removeItem(LAST_ORDER_KEY);
    if (!cart.length) { emptyState.hidden = false; return; }
    form.hidden = false; summary.hidden = false;
    renderAll();
    loadLocations();
  }
  // The catalogue is fetched asynchronously by products.js. Re-render the
  // summary once it arrives so a saved cart is not validated against an empty list.
  document.addEventListener('mm-luxe-catalogue-loaded', () => {
    state.catalogueReady = true;
    renderAll();
  });
  init();
})();
