const express = require('express');
const DeliveryLocation = require('../models/DeliveryLocation');
const { loadSettings } = require('../services/settings');
const { publicLocation, matchFromList } = require('../services/delivery');
const { seedDeliveryLocations } = require('../services/seed');

const router = express.Router();

router.get('/locations', async (req, res, next) => {
  try {
    let [rows, settings, total] = await Promise.all([
      DeliveryLocation.find({ active: true }).sort({ name: 1 }).lean(),
      loadSettings(),
      DeliveryLocation.countDocuments({})
    ]);

    // Recover automatically if the database is connected but the location collection
    // has never been seeded (for example, after changing Atlas databases).
    if (total === 0) {
      await seedDeliveryLocations();
      [rows, settings] = await Promise.all([
        DeliveryLocation.find({ active: true }).sort({ name: 1 }).lean(),
        loadSettings()
      ]);
    }
    if (!rows.length) return res.status(503).json({ error: 'delivery_locations_unavailable', message: 'Delivery areas are not configured yet. Please contact the shop.' });
    res.json({ locations: rows.map(row => publicLocation(row, settings)), gpsMatching: !!settings.gpsMatchingEnabled });
  } catch (error) { next(error); }
});

router.post('/match-gps', async (req, res, next) => {
  try {
    const { latitude, longitude, accuracy } = req.body || {};
    const settings = await loadSettings();
    if (!settings.gpsMatchingEnabled) return res.json({ status: 'unavailable' });
    const refs = await DeliveryLocation.find({ active: true, coordinatesVerified: true }).lean();
    res.json(matchFromList(Number(latitude), Number(longitude), accuracy === undefined ? NaN : Number(accuracy), refs, settings));
  } catch (error) { next(error); }
});

module.exports = router;
