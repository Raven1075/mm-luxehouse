const express = require('express');
const { publicStorefrontCatalogue } = require('../services/catalogue');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try { res.json(await publicStorefrontCatalogue()); } catch (error) { next(error); }
});

module.exports = router;
