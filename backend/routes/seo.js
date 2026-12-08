const express = require('express');
const Product = require('../models/Product');
const { getProductSeo, absoluteUrl, cleanText, escapeHtml } = require('../services/productSeo');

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

// Google Merchant Center product feed. Keep the feed aligned with live catalogue
// prices, stock and product URLs; never manufacture GTINs or review data.
router.get('/merchant-center.xml', async (req, res, next) => {
  try {
    const products = await Product.find({ shopId: null, archived: { $ne: true } })
      .populate('categoryId', 'name').populate('brandId', 'name')
      .sort({ legacyId: 1 }).lean();
    const base = storefrontBase();
    const apiOrigin = `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
    const feedImageUrl = value => {
      const raw = String(value || '').trim();
      if (!raw) return '';
      if (/^https?:\/\//i.test(raw)) return raw;
      if (raw.startsWith('/uploads/')) return absoluteUrl(raw, apiOrigin);
      return absoluteUrl(raw, base);
    };
    const items = products.filter(product => product.slug).map(product => {
      const productImages = (Array.isArray(product.images) && product.images.length ? product.images : [product.image]).map(feedImageUrl).filter(Boolean);
      const seo = getProductSeo({ ...product, images: productImages, image: productImages[0] || '' }, base);
      const title = cleanText(`${seo.brand ? `${seo.brand} ` : ''}${seo.name}`, 150);
      const description = cleanText(product.seoDescription || product.description || seo.description, 5000);
      const availability = product.available !== false && !(product.stockQuantity != null && Number(product.stockQuantity) <= 0) ? 'in_stock' : 'out_of_stock';
      const price = Number(seo.price);
      const tags = [
        ['g:id', product.sku || product.legacyId], ['g:title', title], ['g:description', description],
        ['g:link', seo.canonicalUrl], ['g:image_link', seo.images[0] || absoluteUrl(product.image, base)],
        ['g:availability', availability], ['g:condition', 'new'], ['g:brand', seo.brand],
        ['g:product_type', seo.category]
      ];
      const regularPrice = Number(seo.regularPrice);
      if (Number.isFinite(regularPrice) && regularPrice >= 0) tags.push(['g:price', `${regularPrice.toFixed(2)} KES`]);
      if (Number.isFinite(price) && price >= 0 && Number.isFinite(regularPrice) && price < regularPrice) tags.push(['g:sale_price', `${price.toFixed(2)} KES`]);
      productImages.slice(1, 11).forEach(image => tags.push(['g:additional_image_link', image]));
      if (Array.isArray(product.colors) && product.colors.length === 1) tags.push(['g:color', product.colors[0]]);
      return `<item>${tags.filter(([, value]) => value !== '').map(([key, value]) => `<${key}>${xmlEscape(value)}</${key}>`).join('')}</item>`;
    });
    const xml = `<?xml version="1.0" encoding="UTF-8"?><rss xmlns:g="http://base.google.com/ns/1.0" version="2.0"><channel><title>M&amp;M Luxe House product feed</title><link>${xmlEscape(base)}</link><description>Current products available from M&amp;M Luxe House, Kenya.</description>${items.join('')}</channel></rss>`;
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=900, s-maxage=1800' });
    res.send(xml);
  } catch (error) { next(error); }
});

router.get('/robots.txt', (req, res) => {
  const apiOrigin = `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /checkout.html\nDisallow: /admin.html\nSitemap: ${apiOrigin}/api/seo/sitemap.xml\n`);
});

module.exports = router;
