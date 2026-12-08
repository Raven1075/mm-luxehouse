const test = require('node:test');
const assert = require('node:assert/strict');
const { getProductSeo, renderProductFallback, absoluteUrl } = require('../services/productSeo');

test('builds specific product metadata and merchant structured data from actual catalogue fields', () => {
  const seo = getProductSeo({
    name: 'Luminor Marina', brand: 'Panerai', category: 'Timepieces', slug: 'panerai-luminor-marina',
    description: 'A stainless steel watch with a black dial.', image: '/uploads/products/watch.jpg',
    price: 125000, salePrice: 119000, available: true, stockQuantity: 3, sku: 'PAN-LM-001'
  }, 'https://mmluxe.co.ke');
  assert.match(seo.title, /Panerai Luminor Marina/);
  assert.match(seo.description, /Luminor Marina/);
  assert.equal(seo.canonicalUrl, 'https://mmluxe.co.ke/product.html?slug=panerai-luminor-marina');
  assert.equal(seo.jsonLd['@type'], 'Product');
  assert.equal(seo.jsonLd.brand.name, 'Panerai');
  assert.equal(seo.jsonLd.offers.priceCurrency, 'KES');
  assert.equal(seo.jsonLd.offers.price, '119000.00');
  assert.equal(seo.jsonLd.offers.availability, 'https://schema.org/InStock');
  assert.equal(seo.jsonLd.sku, 'PAN-LM-001');
  assert.equal(seo.jsonLd.aggregateRating, undefined);
});

test('uses out-of-stock state and respects existing SEO overrides', () => {
  const seo = getProductSeo({
    name: 'Steel Watch', slug: 'steel-watch', seoTitle: 'Custom product title',
    metaDescription: 'Approved custom description.', price: 4500, available: true, stockQuantity: 0
  });
  assert.equal(seo.title, 'Custom product title');
  assert.equal(seo.description, 'Steel Watch: Approved custom description.');
  assert.equal(seo.jsonLd.offers.availability, 'https://schema.org/OutOfStock');
});

test('renders crawlable escaped product content and resolves relative images', () => {
  const product = { name: 'Watch & Script', description: 'A useful watch.', image: 'https://cdn.example/watch.jpg' };
  const seo = getProductSeo({ ...product, slug: 'watch-script', price: 500 }, 'https://mmluxe.co.ke');
  const html = renderProductFallback(product, seo);
  assert.match(html, /<h1>Watch &amp; Script<\/h1>/);
  assert.doesNotMatch(html, /<script>\s*<\/script>/);
  assert.equal(absoluteUrl('/uploads/products/a.jpg', 'https://api.mmluxe.co.ke'), 'https://api.mmluxe.co.ke/uploads/products/a.jpg');
});


test('uses the configured default option price when product variants are enabled', () => {
  const seo = getProductSeo({
    name: 'Chronograph Watch', slug: 'chronograph-watch', price: 7000,
    variationsEnabled: true, defaultVariantId: 'v2',
    variants: [
      { _id: 'v1', name: 'Silver', price: 7000, salePrice: 6500 },
      { _id: 'v2', name: 'Gold', price: 8500, salePrice: 8000 }
    ]
  });
  assert.equal(seo.regularPrice, 8500);
  assert.equal(seo.price, 8000);
  assert.equal(seo.jsonLd.offers.price, '8000.00');
});
