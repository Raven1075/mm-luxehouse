const express = require('express');
const Product = require('../models/Product');

const router = express.Router();
const storefrontBase = () => String(process.env.STOREFRONT_BASE_URL || 'https://mmluxe.co.ke').replace(/\/+$/, '');
const xmlEscape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);


// Permanently redirect legacy product URLs to the current readable product URL.
// Supports historical slug query strings and numeric catalogue IDs.
router.get('/legacy-product', async (req, res, next) => {
  try {
    const rawSlug = String(req.query.slug || '').trim().toLowerCase();
    const rawId = String(req.query.id || req.query.productId || '').trim();
    let product = null;
    if (rawSlug) product = await Product.findOne({ shopId: null, slug: rawSlug, archived: { $ne: true } }).select('slug').lean();
    if (!product && rawId) {
      const numericId = Number(rawId);
      if (Number.isSafeInteger(numericId) && numericId > 0) {
        product = await Product.findOne({ shopId: null, legacyId: numericId, archived: { $ne: true } }).select('slug').lean();
      }
      if (!product && /^[a-f0-9]{24}$/i.test(rawId)) {
        product = await Product.findOne({ shopId: null, _id: rawId, archived: { $ne: true } }).select('slug').lean();
      }
    }
    if (!product || !product.slug) return res.status(404).type('text').send('Product not found.');
    res.set('Cache-Control', 'public, max-age=3600');
    return res.redirect(301, `${storefrontBase()}/products/${encodeURIComponent(product.slug)}`);
  } catch (error) { next(error); }
});

// Keep the last successfully generated sitemap in memory. Search crawlers must
// still receive a valid XML document during a brief MongoDB reconnect/cold start.
let cachedSitemapXml = null;
let cachedSitemapAt = 0;
const SITEMAP_CACHE_MS = 10 * 60 * 1000;

function buildSitemapXml(products = []) {
  const base = storefrontBase();
  const urls = [
    { loc: `${base}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${base}/products`, changefreq: 'daily', priority: '0.95' },
    { loc: `${base}/products?collection=timepieces`, changefreq: 'daily', priority: '0.9' },
    { loc: `${base}/products?collection=scents`, changefreq: 'daily', priority: '0.9' },
    { loc: `${base}/products?collection=sneakers`, changefreq: 'daily', priority: '0.9' },
    ...products.filter(product => product.slug).map(product => ({
      loc: `${base}/products/${encodeURIComponent(product.slug)}`,
      lastmod: product.updatedAt ? new Date(product.updatedAt).toISOString() : null,
      changefreq: 'weekly', priority: '0.8'
    }))
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url => `<url><loc>${xmlEscape(url.loc)}</loc>${url.lastmod ? `<lastmod>${xmlEscape(url.lastmod)}</lastmod>` : ''}<changefreq>${url.changefreq}</changefreq><priority>${url.priority}</priority></url>`).join('')}</urlset>`;
}

router.get('/sitemap.xml', async (req, res) => {
  try {
    const now = Date.now();
    if (cachedSitemapXml && now - cachedSitemapAt < SITEMAP_CACHE_MS) {
      res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=600', 'X-Sitemap-Source': 'cache' });
      return res.status(200).send(cachedSitemapXml);
    }
    // Avoid querying MongoDB while it is disconnected; serve last known-good XML
    // or a valid static baseline so crawlers never receive a database 503 here.
    if (require('mongoose').connection.readyState !== 1) {
      const xml = cachedSitemapXml || buildSitemapXml();
      res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=600', 'X-Sitemap-Source': cachedSitemapXml ? 'stale-cache' : 'fallback' });
      return res.status(200).send(xml);
    }
    const products = await Product.find({ shopId: null, archived: { $ne: true } })
      .select('slug updatedAt')
      .sort({ legacyId: 1 })
      .maxTimeMS(5000)
      .lean();
    cachedSitemapXml = buildSitemapXml(products);
    cachedSitemapAt = now;
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=600', 'X-Sitemap-Source': 'database' });
    return res.status(200).send(cachedSitemapXml);
  } catch (error) {
    console.error('Sitemap generation failed:', error);
    const xml = cachedSitemapXml || buildSitemapXml();
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=120', 'X-Sitemap-Source': cachedSitemapXml ? 'stale-cache' : 'fallback' });
    return res.status(200).send(xml);
  }
});

router.get('/robots.txt', (req, res) => {
  const apiOrigin = `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /checkout.html\nDisallow: /admin.html\nSitemap: ${apiOrigin}/api/seo/sitemap.xml\n`);
});

module.exports = router;
