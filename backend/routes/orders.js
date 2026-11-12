const express = require('express');
const crypto = require('crypto');
const Order = require('../models/Order');
const DeliveryLocation = require('../models/DeliveryLocation');
const catalogue = require('../../frontend/js/products.js');   // same catalogue the storefront uses
const { loadSettings } = require('../services/settings');
const { publicLocation, matchFromList } = require('../services/delivery');
const { buildOrder } = require('../services/orderBuilder');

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
    const [rows, settings] = await Promise.all([DeliveryLocation.find({ active: true }).lean(), loadSettings()]);
    const locations = new Map(rows.map(row => [row.slug, publicLocation(row, settings)]));

    const gps = req.body && req.body.delivery && req.body.delivery.gps;
    const gpsMatch = gps && req.body.delivery.source === 'gps'
      ? matchFromList(Number(gps.latitude), Number(gps.longitude), gps.accuracy === undefined ? NaN : Number(gps.accuracy), rows.filter(r => r.coordinatesVerified), settings)
      : null;

    const result = buildOrder(req.body, { catalogue, locations, gpsMatch });
    if (result.errors) return res.status(400).json({ error: 'invalid_order', errors: result.errors });
    if (result.priceChanged) return res.status(409).json({ error: 'price_changed', message: 'Prices or the delivery fee changed. Please review your order total.', quote: result.quote });

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const order = await Order.create({ ...result.draft, orderNumber: newOrderNumber() });
        const { _id, __v, ...plain } = order.toObject();
        return res.status(201).json({ order: plain });
      } catch (error) {
        if (error.code !== 11000) throw error;      // retry only on an order number collision
      }
    }
    throw new Error('Could not allocate an order number');
  } catch (error) { next(error); }
});

module.exports = router;
