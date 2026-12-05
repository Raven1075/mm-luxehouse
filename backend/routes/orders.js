const express = require('express');
const crypto = require('crypto');
const Order = require('../models/Order');
const DeliveryLocation = require('../models/DeliveryLocation');
const { loadSettings } = require('../services/settings');
const { publicLocation } = require('../services/delivery');
const { matchGpsToDeliveryArea } = require('../services/deliveryGeocoder');
const { buildOrder } = require('../services/orderBuilder');
const { loadStorefrontCatalogue } = require('../services/catalogue');
const { findOrCreateCustomer, recordCustomerOrder } = require('../services/customers');
const { reserveInventory, releaseInventory } = require('../services/inventory');
const { invalidateStorefrontCatalogue } = require('../services/cache');
const { sendOrderNotifications } = require('../services/orderNotifications');
const { sendOrderPushNotifications } = require('../services/orderPushNotifications');
const { normalizeOrderNumber } = require('../services/orderTracking');

const router = express.Router();

// Keep order creation tightly rate-limited. Tracking has its own slightly
// higher allowance so automatic status refreshes do not block checkout.
const hits = new Map();
const trackingHits = new Map();
function createOrderLimiter(req, res, next) {
  const now = Date.now();
  const recent = (hits.get(req.ip) || []).filter(time => now - time < 600000);
  if (recent.length >= 12) return res.status(429).json({ error: 'too_many_requests', message: 'Too many attempts. Please wait a few minutes and try again.' });
  recent.push(now); hits.set(req.ip, recent);
  next();
}
function trackingLimiter(req, res, next) {
  const now = Date.now();
  const recent = (trackingHits.get(req.ip) || []).filter(time => now - time < 600000);
  if (recent.length >= 600) return res.status(429).json({ error: 'too_many_requests', message: 'Too many tracking refreshes. Please wait a few minutes and try again.' });
  recent.push(now); trackingHits.set(req.ip, recent);
  next();
}

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function newOrderNumber() {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }).replace(/-/g, '').slice(2);
  const suffix = Array.from({ length: 5 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return `MM-${day}-${suffix}`;
}

const CUSTOMER_STATUS = [
  { key: 'new', label: 'Order placed', description: 'We have received your order.' },
  { key: 'confirmed', label: 'Order confirmed', description: 'Your order has been confirmed.' },
  { key: 'processing', label: 'Processing', description: 'Your order is being prepared.' },
  { key: 'dispatched', label: 'Dispatched', description: 'Your order has left us.' },
  { key: 'delivered', label: 'Delivered', description: 'Your order has been delivered.' }
];

function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  else if (digits.length === 9) digits = `254${digits}`;
  return digits;
}

// Public order lookup. Customers must provide both their order number and
// the email address or phone number used at checkout. Never return private
// delivery addresses, payment references, internal notes, or customer details.
router.post('/track', trackingLimiter, async (req, res, next) => {
  try {
    const orderNumber = normalizeOrderNumber(req.body?.orderNumber);
    const contact = typeof req.body?.contact === 'string' ? req.body.contact.trim().slice(0, 120) : '';
    if (!orderNumber || !contact) return res.status(400).json({ message: 'Enter your order number and checkout email or phone number.' });
    const order = await Order.findOne({ orderNumber }).select('orderNumber customer status createdAt updatedAt statusHistory delivery.courierName delivery.trackingReference delivery.trackingUrl delivery.customerUpdate').lean();
    const emailMatch = contact.includes('@') && String(order?.customer?.email || '').trim().toLowerCase() === contact.toLowerCase();
    const phoneMatch = !contact.includes('@') && normalizePhone(order?.customer?.phone) === normalizePhone(contact) && normalizePhone(contact).length >= 9;
    if (!order || (!emailMatch && !phoneMatch)) return res.status(404).json({ message: 'We could not find an order with those details. Check them and try again.' });

    const history = new Map();
    for (const entry of order.statusHistory || []) {
      if (entry.to && entry.createdAt) history.set(entry.to, entry.createdAt);
    }
    const steps = CUSTOMER_STATUS.map((step, index) => {
      const currentIndex = CUSTOMER_STATUS.findIndex(item => item.key === order.status);
      const cancelled = order.status === 'cancelled';
      const done = !cancelled && currentIndex >= index;
      let at = step.key === 'new' ? order.createdAt : history.get(step.key) || null;
      return { key: step.key, label: step.label, description: step.description, completed: done, current: !cancelled && order.status === step.key, at: done ? at : null };
    });
    const payload = {
      orderNumber: order.orderNumber,
      status: order.status,
      placedAt: order.createdAt,
      updatedAt: order.updatedAt,
      steps,
      cancelled: order.status === 'cancelled',
      statusUpdatedAt: history.get(order.status) || order.updatedAt
    };
    if (order.status === 'dispatched' || order.status === 'delivered') {
      payload.delivery = {
        courierName: order.delivery?.courierName || null,
        trackingReference: order.delivery?.trackingReference || null,
        trackingUrl: order.delivery?.trackingUrl || null,
        customerUpdate: order.delivery?.customerUpdate || null
      };
    }
    res.set('Cache-Control', 'no-store');
    res.json({ order: payload });
  } catch (error) { next(error); }
});

router.post('/', createOrderLimiter, async (req, res, next) => {
  try {
    const [rows, settings, catalogue] = await Promise.all([DeliveryLocation.find({ active: true }).lean(), loadSettings(), loadStorefrontCatalogue()]);
    const locations = new Map(rows.map(row => [row.slug, publicLocation(row, settings)]));

    const gps = req.body && req.body.delivery && req.body.delivery.gps;
    const gpsMatch = gps && req.body.delivery.source === 'gps'
      ? await matchGpsToDeliveryArea({ latitude: gps.latitude, longitude: gps.longitude, accuracy: gps.accuracy, locations: rows, settings })
      : null;

    const result = buildOrder(req.body, { catalogue, locations, gpsMatch });
    if (result.errors) return res.status(400).json({ error: 'invalid_order', errors: result.errors });
    if (result.priceChanged) return res.status(409).json({ error: 'price_changed', message: 'Prices or the delivery fee changed. Please review your order total.', quote: result.quote });

    const customer = await findOrCreateCustomer(result.draft.customer);
    const reserved = await reserveInventory(result.draft.items);
    if (reserved === false) return res.status(409).json({ error: 'out_of_stock', message: 'One or more items just sold out. Please review your bag.' });
    let orderCreated = false;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const orderNumber = newOrderNumber();
          const draft = { ...result.draft, customerId: customer._id, orderNumber };
          const order = await Order.create(draft);
          orderCreated = true;
          await invalidateStorefrontCatalogue();
          await recordCustomerOrder(customer._id, order.total);
          // Email failures must never roll back or hide a successfully-created order.
          sendOrderNotifications(order.toObject()).catch(error => console.error('[order-email] notification processing failed:', error.message));
          sendOrderPushNotifications(order.toObject()).catch(error => console.error('[order-push] notification processing failed:', error.message));
          const { _id, __v, ...plain } = order.toObject();
          return res.status(201).json({
            order: plain,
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

module.exports = router;
