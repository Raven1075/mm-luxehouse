const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function money(value) {
  return `KES ${Number(value || 0).toLocaleString('en-KE')}`;
}

function orderSummary(order) {
  const rows = (order.items || []).map(item => ({
    name: [item.name, item.color, item.variant].filter(Boolean).join(' · '),
    qty: Number(item.qty || 0),
    total: Number(item.lineTotal ?? (Number(item.unitPrice || 0) * Number(item.qty || 0)))
  }));
  const lines = rows.map(row => `${row.name} × ${row.qty} — ${money(row.total)}`).join('\n');
  const delivery = order.delivery || {};
  return [
    `Order: ${order.orderNumber}`,
    `Customer: ${order.customer?.name || ''}`,
    `Phone: ${order.customer?.phone || ''}`,
    `Email: ${order.customer?.email || 'Not provided'}`,
    '', 'Items:', lines,
    '', `Subtotal: ${money(order.subtotal)}`,
    `Delivery: ${delivery.locationName || delivery.method || 'To be confirmed'}${delivery.feePending ? ' (fee pending)' : ''} — ${money(delivery.fee)}`,
    `Total: ${money(order.total)}`,
    `Payment: ${order.payment?.method || 'Not specified'} (${order.payment?.status || 'pending'})`,
    `Address: ${[delivery.estate, delivery.street, delivery.landmark, delivery.instructions].filter(Boolean).join(', ') || 'Not provided'}`
  ].join('\n');
}

function orderHtml(order, heading, trackingUrl = '') {
  const delivery = order.delivery || {};
  const items = (order.items || []).map(item => `<tr><td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml([item.name, item.color, item.variant].filter(Boolean).join(' · '))} × ${Number(item.qty || 0)}</td><td style="padding:10px;border-bottom:1px solid #eee;text-align:right">${escapeHtml(money(item.lineTotal ?? (Number(item.unitPrice || 0) * Number(item.qty || 0))))}</td></tr>`).join('');
  const row = (label, value, strong = false) => `<tr><td style="padding:7px 0;color:#666">${escapeHtml(label)}</td><td style="padding:7px 0;text-align:right;${strong ? 'font-weight:700;color:#111' : ''}">${escapeHtml(value)}</td></tr>`;
  return `<!doctype html><html><body style="margin:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#222"><div style="max-width:620px;margin:24px auto;background:#fff;padding:28px"><h2 style="margin-top:0">${escapeHtml(heading)}</h2><p>Order <strong>${escapeHtml(order.orderNumber)}</strong></p><table style="width:100%;border-collapse:collapse">${items}</table><table style="width:100%;margin-top:14px;border-collapse:collapse">${row('Subtotal', money(order.subtotal))}${row('Delivery', `${delivery.locationName || delivery.method || 'To be confirmed'}${delivery.feePending ? ' (fee pending)' : ''} — ${money(delivery.fee)}`)}${row('Total', money(order.total), true)}</table><h3>Delivery details</h3><p>${escapeHtml([delivery.estate, delivery.street, delivery.landmark, delivery.instructions].filter(Boolean).join(', ') || 'Not provided')}</p><p>Payment: ${escapeHtml(order.payment?.method || '')} (${escapeHtml(order.payment?.status || '')})</p><p>Customer: ${escapeHtml(order.customer?.name || '')}<br>Phone: ${escapeHtml(order.customer?.phone || '')}<br>Email: ${escapeHtml(order.customer?.email || 'Not provided')}</p>${trackingUrl ? `<div style="margin:24px 0;padding:18px;background:#f4f7fc;border-radius:10px;text-align:center"><p style="margin:0 0 12px;font-weight:700;color:#102b62">Follow your order</p><a href="${escapeHtml(trackingUrl)}" style="display:inline-block;padding:13px 22px;background:#102b62;color:#fff;text-decoration:none;border-radius:7px;font-weight:700">Track your order</a><p style="margin:12px 0 0;font-size:12px;color:#666">This private link opens your order status directly. You will not need to enter your details again.</p></div>` : ''}<p style="color:#777;font-size:12px">M&amp;M Luxe House</p></div></body></html>`;
}

async function sendEmail({ to, subject, html, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new Error('Resend is not configured (RESEND_API_KEY / RESEND_FROM_EMAIL).');
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, html, text })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Resend API returned ${response.status}: ${body.message || body.name || 'email send failed'}`);
  return body;
}

async function sendOrderNotifications(order, { trackingToken } = {}) {
  const merchantEmail = String(process.env.ORDER_NOTIFICATION_EMAIL || '').trim();
  const customerEmail = String(order.customer?.email || '').trim();
  const summary = orderSummary(order);
  const storefrontBase = String(process.env.STOREFRONT_BASE_URL || 'https://mmluxe.co.ke').replace(/\/+$/, '');
  const trackingUrl = trackingToken ? `${storefrontBase}/track-order.html#token=${encodeURIComponent(trackingToken)}` : '';
  const customerText = `Thank you for shopping with M&M Luxe House. Your order has been received.\n\n${summary}${trackingUrl ? `\n\nTrack your order: ${trackingUrl}\nThis private link opens your order status directly without asking for your details again.` : ''}`;
  const tasks = [];
  if (merchantEmail) tasks.push(sendEmail({ to: merchantEmail, subject: `New order ${order.orderNumber} — M&M Luxe House`, html: orderHtml(order, 'New order received'), text: `A new order has been placed.\n\n${summary}` }).then(() => ({ recipient: 'merchant', sent: true })).catch(error => ({ recipient: 'merchant', sent: false, error: error.message })));
  if (customerEmail) tasks.push(sendEmail({ to: customerEmail, subject: `Order confirmation ${order.orderNumber} — M&M Luxe House`, html: orderHtml(order, 'Thank you for your order', trackingUrl), text: customerText }).then(() => ({ recipient: 'customer', sent: true })).catch(error => ({ recipient: 'customer', sent: false, error: error.message })));
  if (!tasks.length) return [];
  const results = await Promise.all(tasks);
  results.filter(result => !result.sent).forEach(result => console.error(`[order-email] ${result.recipient} notification failed: ${result.error}`));
  return results;
}

module.exports = { sendOrderNotifications, orderSummary, orderHtml };
