const express = require('express');
const { publicStorefrontCatalogue, publicHomeCatalogue, publicProduct } = require('../services/catalogue');
const Product = require('../models/Product');
const Brand = require('../models/Brand');
const { STOREFRONT_CATALOGUE_KEY, STOREFRONT_HOME_CATALOGUE_KEY, STOREFRONT_BRANDS_KEY, getJson, setJson } = require('../services/cache');

const router = express.Router();

// Public, read-only brand data for storefront brand tiles. Only active brands
// belonging to the public storefront are exposed; admin routes remain protected.
router.get('/brands', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=1800');
    const cached = await getJson(STOREFRONT_BRANDS_KEY);
    if (cached) return res.json(cached);
    const brands = await Brand.find({ shopId: null, active: true })
      .select('name slug category logo featured sortOrder')
      .sort({ featured: -1, sortOrder: 1, name: 1 })
      .lean();
    const payload = { brands };
    await setJson(STOREFRONT_BRANDS_KEY, payload, 300);
    res.json(payload);
  } catch (error) { next(error); }
});

router.get('/', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
    const isHomeView = req.query.view === 'home';
    const cacheKey = isHomeView ? STOREFRONT_HOME_CATALOGUE_KEY : STOREFRONT_CATALOGUE_KEY;
    const cached = await getJson(cacheKey);
    if (cached) return res.json(cached);
    const catalogue = isHomeView ? await publicHomeCatalogue() : await publicStorefrontCatalogue();
    await setJson(cacheKey, catalogue, isHomeView ? 300 : 60);
    res.json(catalogue);
  } catch (error) { next(error); }
});

// A compact, indexed server query for type-ahead. Unlike the catalogue route,
// this never sends the full product collection to the browser.
router.get('/search', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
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
