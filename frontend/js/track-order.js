(function () {
  'use strict';
  const form = document.getElementById('trackingForm');
  const button = document.getElementById('trackButton');
  const errorBox = document.getElementById('trackingError');
  const result = document.getElementById('trackingResult');
  const refreshNote = document.getElementById('trackingRefresh');
  const orderInput = document.getElementById('orderNumber');
  const contactInput = document.getElementById('contact');
  const SESSION_KEY = 'mmLuxeOrderTrackingSession';
  const POLL_MS = 5000; // Check every five seconds so dispatch updates appear within ten seconds.
  const statusLabels = { new: 'Order placed', confirmed: 'Order confirmed', processing: 'Processing', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const date = value => value ? new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' }).format(new Date(value)) : '';
  let credentials = null;
  let accessToken = null;
  let pollTimer = null;
  let requestInFlight = false;
  let lastUpdated = null;

  // The canonical format is MM-YYMMDD-ABCDE. Customers can type/paste it
  // without punctuation; this formatter inserts separators as they type.
  function formatOrderNumber(value) {
    const raw = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!raw) return '';
    if (!raw.startsWith('MM')) return raw.slice(0, 16);
    const rest = raw.slice(2);
    if (rest.length <= 6) return `MM-${rest}`;
    return `MM-${rest.slice(0, 6)}-${rest.slice(6, 11)}`;
  }
  orderInput.addEventListener('input', () => {
    const formatted = formatOrderNumber(orderInput.value);
    if (orderInput.value !== formatted) orderInput.value = formatted;
  });

  function render(order) {
    const steps = (order.steps || []).map(step => `<li class="${step.completed ? 'completed' : ''} ${step.current ? 'current' : ''}"><strong>${escape(step.label)}</strong><small>${escape(step.description)}${step.at ? ` · ${escape(date(step.at))}` : ''}</small></li>`).join('');
    const delivery = order.delivery || {};
    const deliveryInfo = order.status === 'dispatched' || order.status === 'delivered' ? `
      <div class="tracking-delivery"><h3>Delivery details</h3>
        ${delivery.courierName ? `<p><strong>Delivery partner:</strong> ${escape(delivery.courierName)}</p>` : ''}
        ${delivery.trackingReference ? `<p><strong>Tracking reference:</strong> ${escape(delivery.trackingReference)}</p>` : ''}
        ${delivery.customerUpdate ? `<p>${escape(delivery.customerUpdate)}</p>` : ''}
        ${delivery.trackingUrl && /^https?:\/\//i.test(delivery.trackingUrl) ? `<p><a href="${escape(delivery.trackingUrl)}" target="_blank" rel="noopener noreferrer">Open courier tracking</a></p>` : ''}
        ${!delivery.courierName && !delivery.trackingReference && !delivery.customerUpdate ? '<p>Contact us if you need help with the delivery.</p>' : ''}
      </div>` : '';
    result.innerHTML = `<div class="tracking-order-meta"><div><h2>${escape(order.orderNumber)}</h2><p>Placed ${escape(date(order.placedAt))}</p></div><span class="tracking-status-pill ${order.cancelled ? 'cancelled' : ''}">${escape(statusLabels[order.status] || order.status)}</span></div>
      ${order.cancelled ? '<div class="tracking-cancelled">This order has been cancelled. Please contact us if you need assistance.</div>' : `<ol class="tracking-steps">${steps}</ol>`}${deliveryInfo}
      <p class="tracking-last-updated">Last updated: ${escape(date(order.updatedAt || order.statusUpdatedAt || order.placedAt))}</p><button type="button" class="tracking-change-order" data-change-tracking>Track another order</button>`;
    result.hidden = false;
    refreshNote.hidden = false;
    lastUpdated = order.updatedAt || order.statusUpdatedAt || order.placedAt || null;
    if (order.status === 'delivered' || order.status === 'cancelled') stopPolling();
  }

  async function lookup({ silent = false } = {}) {
    if ((!credentials && !accessToken) || requestInFlight || (document.hidden && silent)) return;
    requestInFlight = true;
    if (!silent) {
      errorBox.hidden = true;
      button.disabled = true;
      button.textContent = 'Checking order…';
    }
    try {
      const response = await fetch(window.MM_CONFIG.apiUrl(accessToken ? '/api/orders/track/access' : '/api/orders/track'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(accessToken ? { token: accessToken } : credentials), cache: 'no-store', referrerPolicy: 'no-referrer'
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 404) clearSession();
        throw new Error(body.message || 'We could not retrieve this order. Please try again.');
      }
      render(body.order);
      if (!silent) form.hidden = true;
      if (body.order.status !== 'delivered' && body.order.status !== 'cancelled') startPolling();
    } catch (error) {
      if (!silent || !result.hidden) {
        errorBox.textContent = silent ? 'We could not refresh the order just now. We will try again shortly.' : (error.message || 'Tracking is temporarily unavailable. Please try again.');
        errorBox.hidden = false;
      }
    } finally {
      requestInFlight = false;
      if (!silent) {
        button.disabled = false;
        button.innerHTML = 'Track order <span aria-hidden="true">→</span>';
      }
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = window.setInterval(() => lookup({ silent: true }), POLL_MS);
  }
  function stopPolling() {
    if (pollTimer) window.clearInterval(pollTimer);
    pollTimer = null;
  }
  function clearSession() {
    credentials = null;
    accessToken = null;
    try { sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
    if (window.location.hash) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    stopPolling();
    refreshNote.hidden = true;
    form.hidden = false;
    result.hidden = true;
  }

  result.addEventListener('click', event => {
    if (event.target.closest('[data-change-tracking]')) { clearSession(); orderInput.value = ''; contactInput.value = ''; errorBox.hidden = true; orderInput.focus(); }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    credentials = { orderNumber: formatOrderNumber(orderInput.value).trim(), contact: contactInput.value.trim() };
    if (!credentials.orderNumber || !credentials.contact) return;
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(credentials)); } catch (_) {}
    await lookup();
  });

  // Refresh immediately when the customer returns to the tab, then continue
  // periodic checks while it remains open. Session storage survives refreshes
  // but is cleared when the tab/session ends.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (credentials || accessToken)) lookup({ silent: true });
  });
  window.addEventListener('pageshow', () => {
    if ((credentials || accessToken) && !result.hidden) lookup({ silent: true });
  });

  // Email links carry a 256-bit bearer token in the URL fragment. Fragments are
  // not sent in HTTP requests or referrer headers; only this script submits it
  // to the dedicated read-only access endpoint.
  const tokenMatch = String(window.location.hash || '').match(/^#token=([A-Za-z0-9_-]{43})$/);
  if (tokenMatch) {
    accessToken = tokenMatch[1];
    form.hidden = true;
    errorBox.hidden = true;
    lookup();
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (!accessToken && saved && typeof saved.orderNumber === 'string' && typeof saved.contact === 'string') {
      credentials = saved;
      orderInput.value = saved.orderNumber;
      contactInput.value = saved.contact;
      lookup();
    }
  } catch (_) { clearSession(); }
})();
