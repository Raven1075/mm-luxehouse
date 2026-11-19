const express = require('express');
const { publicStorefrontCatalogue, publicProduct } = require('../services/catalogue');
const Product = require('../models/Product');
const { STOREFRONT_CATALOGUE_KEY, getJson, setJson } = require('../services/cache');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const cached = await getJson(STOREFRONT_CATALOGUE_KEY);
    if (cached) return res.json(cached);
    const catalogue = await publicStorefrontCatalogue();
    await setJson(STOREFRONT_CATALOGUE_KEY, catalogue, 60);
    res.json(catalogue);
  } catch (error) { next(error); }
});

// A compact, indexed server query for type-ahead. Unlike the catalogue route,
// this never sends the full product collection to the browser.
router.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (!q) return res.json({ products: [] });
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(escaped, 'i');
    const products = await Product.find({ shopId: null, archived: { $ne: true }, available: true, $or: [
      { name: match }, { brand: match }, { productType: match }, { watchType: match }, { tag: match }
    ] }).populate('categoryId', 'name').populate('brandId', 'name slug').sort({ isNew: -1, legacyId: 1 }).limit(8).lean();
    res.json({ products: products.map(product => publicProduct(product)) });
  } catch (error) { next(error); }
});

module.exports = router;
