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

const router = express.Router();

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
