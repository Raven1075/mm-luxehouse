const express = require('express');
const Product = require('../models/Product');

const router = express.Router();
const storefrontBase = () => String(process.env.STOREFRONT_BASE_URL || 'https://mmluxe.co.ke').replace(/\/+$/, '');
const xmlEscape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);

router.get('/sitemap.xml', async (req, res, next) => {
  try {
    const products = await Product.find({ shopId: null, archived: { $ne: true } })
      .select('slug updatedAt available stockQuantity')
      .sort({ legacyId: 1 })
      .lean();
    const base = storefrontBase();
    const urls = [
      { loc: `${base}/`, changefreq: 'daily', priority: '1.0' },
      { loc: `${base}/products.html`, changefreq: 'daily', priority: '0.9' },
      ...products.filter(product => product.slug).map(product => ({
        loc: `${base}/product.html?slug=${encodeURIComponent(product.slug)}`,
        lastmod: product.updatedAt ? new Date(product.updatedAt).toISOString() : null,
        changefreq: 'weekly',
        priority: '0.8'
      }))
    ];
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url => `<url><loc>${xmlEscape(url.loc)}</loc>${url.lastmod ? `<lastmod>${xmlEscape(url.lastmod)}</lastmod>` : ''}<changefreq>${url.changefreq}</changefreq><priority>${url.priority}</priority></url>`).join('')}</urlset>`;
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=600' });
    res.send(body);
  } catch (error) { next(error); }
});

router.get('/robots.txt', (req, res) => {
  const apiOrigin = `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /checkout.html\nDisallow: /admin.html\nSitemap: ${apiOrigin}/api/seo/sitemap.xml\n`);
});

module.exports = router;
