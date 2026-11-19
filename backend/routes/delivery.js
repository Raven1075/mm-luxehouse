const express = require('express');
const DeliveryLocation = require('../models/DeliveryLocation');
const { loadSettings } = require('../services/settings');
const { publicLocation, matchFromList } = require('../services/delivery');

const router = express.Router();

router.get('/locations', async (req, res, next) => {
  try {
    const [rows, settings] = await Promise.all([DeliveryLocation.find({ active: true }).sort({ name: 1 }).lean(), loadSettings()]);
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
