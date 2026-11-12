const express = require('express');
const crypto = require('crypto');
const DeliveryLocation = require('../models/DeliveryLocation');
const Setting = require('../models/Setting');
const Order = require('../models/Order');
const { loadSettings } = require('../services/settings');
const { slugify } = require('../data/deliveryLocations');

const router = express.Router();

// Admin access uses a shared secret from the environment (ADMIN_TOKEN). Without it, admin routes are disabled.
router.use((req, res, next) => {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected || expected.length < 12) return res.status(503).json({ message: 'Admin is disabled. Set ADMIN_TOKEN (12+ characters) in .env.' });
  const given = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = crypto.createHash('sha256').update(given).digest(), b = crypto.createHash('sha256').update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) return res.status(401).json({ message: 'Incorrect admin token.' });
  next();
});

const EDITABLE = ['name', 'aliases', 'region', 'zone', 'deliveryType', 'fee', 'paymentOnDelivery', 'latitude', 'longitude', 'coordinatesVerified', 'radiusKm', 'active'];

function pickLocation(body) {
  const data = {};
  EDITABLE.forEach(key => { if (body[key] !== undefined) data[key] = body[key]; });
  if (typeof data.aliases === 'string') data.aliases = data.aliases.split(',').map(s => s.trim()).filter(Boolean);
  ['fee', 'latitude', 'longitude', 'radiusKm'].forEach(key => { if (data[key] === '' ) data[key] = null; });
  // Coordinates can only be marked verified when both are present
  if (data.coordinatesVerified && (data.latitude === null || data.longitude === null)) throw Object.assign(new Error('Verified coordinates need both latitude and longitude.'), { status: 400 });
  return data;
}

router.get('/locations', async (req, res, next) => {
  try { res.json({ locations: await DeliveryLocation.find({}).sort({ name: 1 }).lean() }); } catch (error) { next(error); }
});

router.post('/locations', async (req, res, next) => {
  try {
    const data = pickLocation(req.body || {});
    if (!data.name) return res.status(400).json({ message: 'Name is required.' });
    const location = await DeliveryLocation.create({ slug: slugify(data.name), ...data });
    res.status(201).json({ location });
  } catch (error) { next(error); }
});

router.patch('/locations/:id', async (req, res, next) => {
  try {
    const current = await DeliveryLocation.findById(req.params.id);
    if (!current) return res.status(404).json({ message: 'Location not found.' });
    const data = pickLocation(req.body || {});
    const nextLat = data.latitude !== undefined ? data.latitude : current.latitude;
    const nextLng = data.longitude !== undefined ? data.longitude : current.longitude;
    if ((data.coordinatesVerified ?? current.coordinatesVerified) && (nextLat === null || nextLng === null)) return res.status(400).json({ message: 'Verified coordinates need both latitude and longitude.' });
    current.set(data);
    await current.save();
    res.json({ location: current.toObject() });
  } catch (error) { next(error); }
});

router.get('/settings', async (req, res, next) => {
  try { res.json({ settings: await loadSettings() }); } catch (error) { next(error); }
});

router.put('/settings', async (req, res, next) => {
  try {
    const body = req.body || {};
    const updates = {};
    if (body.parcelFee !== undefined) {
      const fee = body.parcelFee === '' || body.parcelFee === null ? null : Number(body.parcelFee);
      if (fee !== null && (!Number.isFinite(fee) || fee < 0)) return res.status(400).json({ message: 'Parcel fee must be a positive number or blank.' });
      updates.parcelFee = fee;
    }
    if (body.gpsMatchingEnabled !== undefined) {
      updates.gpsMatchingEnabled = !!body.gpsMatchingEnabled;
      if (updates.gpsMatchingEnabled && !(await DeliveryLocation.exists({ active: true, coordinatesVerified: true }))) {
        return res.status(400).json({ message: 'Verify the coordinates of at least one delivery location before turning on GPS matching.' });
      }
    }
    ['gpsMaxAccuracyM', 'gpsDefaultRadiusKm'].forEach(key => {
      if (body[key] !== undefined && Number.isFinite(Number(body[key])) && Number(body[key]) > 0) updates[key] = Number(body[key]);
    });
    await Promise.all(Object.entries(updates).map(([key, value]) => Setting.updateOne({ key }, { $set: { value } }, { upsert: true })));
    res.json({ settings: await loadSettings() });
  } catch (error) { next(error); }
});

router.get('/orders', async (req, res, next) => {
  try { res.json({ orders: await Order.find({}).sort({ createdAt: -1 }).limit(50).lean() }); } catch (error) { next(error); }
});

module.exports = router;
