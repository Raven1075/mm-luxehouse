(function () {
  'use strict';
  const form = document.getElementById('trackingForm');
  const button = document.getElementById('trackButton');
  const errorBox = document.getElementById('trackingError');
  const result = document.getElementById('trackingResult');
  const statusLabels = { new: 'Order placed', confirmed: 'Order confirmed', processing: 'Processing', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const date = value => value ? new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' }).format(new Date(value)) : '';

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
      ${order.cancelled ? '<div class="tracking-cancelled">This order has been cancelled. Please contact us if you need assistance.</div>' : `<ol class="tracking-steps">${steps}</ol>`}${deliveryInfo}`;
    result.hidden = false;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    errorBox.hidden = true;
    result.hidden = true;
    button.disabled = true;
    button.textContent = 'Checking order…';
    try {
      const response = await fetch(window.MM_CONFIG.apiUrl('/api/orders/track'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ orderNumber: form.orderNumber.value.trim(), contact: form.contact.value.trim() }), cache: 'no-store'
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'We could not retrieve this order. Please try again.');
      render(body.order);
    } catch (error) {
      errorBox.textContent = error.message || 'Tracking is temporarily unavailable. Please try again.';
      errorBox.hidden = false;
    } finally {
      button.disabled = false;
      button.innerHTML = 'Track order <span aria-hidden="true">→</span>';
    }
  });
})();
