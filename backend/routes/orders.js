const express = require('express');
const crypto = require('crypto');
const Order = require('../models/Order');
const DeliveryLocation = require('../models/DeliveryLocation');
const { loadSettings } = require('../services/settings');
const { publicLocation, matchFromList } = require('../services/delivery');
const { buildOrder } = require('../services/orderBuilder');
const { loadStorefrontCatalogue } = require('../services/catalogue');
const { findOrCreateCustomer, recordCustomerOrder } = require('../services/customers');
const { reserveInventory, releaseInventory } = require('../services/inventory');
const { invalidateStorefrontCatalogue } = require('../services/cache');

const router = express.Router();

async function paystackRequest(endpoint, options = {}) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw Object.assign(new Error('Online payments are not configured yet.'), { status: 503 });
  const response = await fetch(`https://api.paystack.co${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== true) {
    throw Object.assign(new Error(payload.message || 'Paystack could not start the payment. Please try again.'), { status: 502 });
  }
  return payload.data;
}

async function verifyPaystackPayment(reference) {
  const data = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
  return data;
}

async function markPaystackPaid(reference, data) {
  const order = await Order.findOne({ 'payment.reference': reference, 'payment.method': 'paystack' });
  if (!order) return null;
  const expectedAmount = Math.round(Number(order.total) * 100);
  if (data.status !== 'success' || data.currency !== 'KES' || Number(data.amount) !== expectedAmount) {
    return { order, verified: false };
  }
  if (data.customer && data.customer.email && order.customer.email && data.customer.email.toLowerCase() !== order.customer.email.toLowerCase()) {
    return { order, verified: false };
  }
  if (order.payment.status !== 'paid') {
    order.payment.status = 'paid';
    order.payment.channel = data.channel || '';
    order.payment.paidAt = data.paid_at ? new Date(data.paid_at) : new Date();
    await order.save();
  }
  return { order, verified: true };
}

// Small in-memory limiter: 12 order attempts per IP per 10 minutes.
const hits = new Map();
function limiter(req, res, next) {
  const now = Date.now();
  const recent = (hits.get(req.ip) || []).filter(time => now - time < 600000);
  if (recent.length >= 12) return res.status(429).json({ error: 'too_many_requests', message: 'Too many attempts. Please wait a few minutes and try again.' });
  recent.push(now); hits.set(req.ip, recent);
  next();
}

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function newOrderNumber() {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }).replace(/-/g, '').slice(2);
  const suffix = Array.from({ length: 5 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return `MM-${day}-${suffix}`;
}

router.post('/', limiter, async (req, res, next) => {
  try {
    const [rows, settings, catalogue] = await Promise.all([DeliveryLocation.find({ active: true }).lean(), loadSettings(), loadStorefrontCatalogue()]);
    const locations = new Map(rows.map(row => [row.slug, publicLocation(row, settings)]));

    const gps = req.body && req.body.delivery && req.body.delivery.gps;
    const gpsMatch = gps && req.body.delivery.source === 'gps'
      ? matchFromList(Number(gps.latitude), Number(gps.longitude), gps.accuracy === undefined ? NaN : Number(gps.accuracy), rows.filter(r => r.coordinatesVerified), settings)
      : null;

    const result = buildOrder(req.body, { catalogue, locations, gpsMatch });
    if (result.errors) return res.status(400).json({ error: 'invalid_order', errors: result.errors });
    if (result.priceChanged) return res.status(409).json({ error: 'price_changed', message: 'Prices or the delivery fee changed. Please review your order total.', quote: result.quote });
    if (result.draft.payment.method === 'paystack' && (!process.env.PAYSTACK_SECRET_KEY || !process.env.PAYSTACK_PUBLIC_KEY)) {
      return res.status(503).json({ message: 'Online card and M-Pesa checkout is being set up. Please choose M-Pesa for now.' });
    }

    const customer = await findOrCreateCustomer(result.draft.customer);
    const reserved = await reserveInventory(result.draft.items);
    if (reserved === false) return res.status(409).json({ error: 'out_of_stock', message: 'One or more items just sold out. Please review your bag.' });
    let orderCreated = false;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const orderNumber = newOrderNumber();
          let paystack = null;
          const paymentReference = result.draft.payment.method === 'paystack'
            ? `MMLUXE-${Date.now()}-${crypto.randomBytes(5).toString('hex')}` : null;
          if (paymentReference) {
            paystack = await paystackRequest('/transaction/initialize', {
              method: 'POST',
              body: JSON.stringify({
                email: result.draft.customer.email,
                amount: String(Math.round(result.draft.total * 100)),
                currency: 'KES',
                reference: paymentReference,
                callback_url: `${(process.env.PUBLIC_APP_URL || `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`).replace(/\/+$/, '')}/checkout.html?paystack=return`,
                metadata: { orderNumber, shop: 'M&M Luxe House' }
              })
            });
          }
          const draft = {
            ...result.draft,
            customerId: customer._id,
            orderNumber,
            ...(paymentReference ? { payment: { ...result.draft.payment, reference: paymentReference, currency: 'KES' } } : {})
          };
          const order = await Order.create(draft);
          orderCreated = true;
          await invalidateStorefrontCatalogue();
          await recordCustomerOrder(customer._id, order.total);
          const { _id, __v, ...plain } = order.toObject();
          return res.status(201).json({
            order: plain,
            ...(paystack ? { payment: { authorizationUrl: paystack.authorization_url, publicKey: process.env.PAYSTACK_PUBLIC_KEY } } : {})
          });
        } catch (error) {
          if (error.code !== 11000) throw error;
        }
      }
      throw new Error('Could not allocate an order number');
    } catch (error) {
      if (!orderCreated) await releaseInventory(reserved);
      throw error;
    }
  } catch (error) { next(error); }
});

router.post('/paystack/verify', async (req, res, next) => {
  try {
    const reference = typeof req.body.reference === 'string' ? req.body.reference.trim() : '';
    if (!reference || reference.length > 120) return res.status(400).json({ message: 'We couldn’t identify that payment. Please contact the shop for help.' });
    const data = await verifyPaystackPayment(reference);
    const result = await markPaystackPaid(reference, data);
    if (!result) return res.status(404).json({ message: 'We couldn’t find an order for that payment. Please contact the shop.' });
    const { _id, __v, ...order } = result.order.toObject();
    return res.json({ order, verified: result.verified });
  } catch (error) { next(error); }
});

module.exports = router;
module.exports.markPaystackPaid = markPaystackPaid;
