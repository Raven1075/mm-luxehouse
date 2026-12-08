'use strict';

const crypto = require('crypto');

const CUSTOMER_STATUS = [
  { key: 'new', label: 'Order placed', description: 'We have received your order.' },
  { key: 'confirmed', label: 'Order confirmed', description: 'Your order has been confirmed.' },
  { key: 'processing', label: 'Processing', description: 'Your order is being prepared.' },
  { key: 'dispatched', label: 'Dispatched', description: 'Your order has left us.' },
  { key: 'delivered', label: 'Delivered', description: 'Your order has been delivered.' }
];

function createTrackingToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashTrackingToken(token) {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

function isValidTrackingToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
}

function buildPublicTrackingPayload(order) {
  const history = new Map();
  for (const entry of order.statusHistory || []) {
    if (entry.to && entry.createdAt) history.set(entry.to, entry.createdAt);
  }
  const currentIndex = CUSTOMER_STATUS.findIndex(item => item.key === order.status);
  const cancelled = order.status === 'cancelled';
  const steps = CUSTOMER_STATUS.map((step, index) => {
    const done = !cancelled && currentIndex >= index;
    const at = step.key === 'new' ? order.createdAt : history.get(step.key) || null;
    return { key: step.key, label: step.label, description: step.description, completed: done, current: !cancelled && order.status === step.key, at: done ? at : null };
  });
  const payload = {
    orderNumber: order.orderNumber, status: order.status, placedAt: order.createdAt, updatedAt: order.updatedAt,
    steps, cancelled, expired: order.payment?.status === 'expired', paymentStatus: order.payment?.status || null,
    expiredAt: order.payment?.expiredAt || null, statusUpdatedAt: history.get(order.status) || order.updatedAt
  };
  if (order.status === 'dispatched' || order.status === 'delivered') {
    payload.delivery = {
      courierName: order.delivery?.courierName || null,
      trackingReference: order.delivery?.trackingReference || null,
      trackingUrl: order.delivery?.trackingUrl || null,
      customerUpdate: order.delivery?.customerUpdate || null
    };
  }
  return payload;
}

function normalizeOrderNumber(value) {
  const raw = typeof value === 'string' ? value.trim().toUpperCase().slice(0, 32) : '';
  const compact = raw.replace(/[\s-]/g, '');
  if (/^MM[A-Z0-9]{11}$/.test(compact)) {
    return `MM-${compact.slice(2, 8)}-${compact.slice(8)}`;
  }
  return raw;
}

module.exports = { normalizeOrderNumber, createTrackingToken, hashTrackingToken, isValidTrackingToken, buildPublicTrackingPayload };
