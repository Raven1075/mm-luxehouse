const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const optimizedAssets = require('../middleware/optimizedAssets');

function responseMock() {
  return {
    headers: {}, file: null,
    vary(value) { this.headers.Vary = this.headers.Vary ? `${this.headers.Vary}, ${value}` : value; },
    set(name, value) { this.headers[name] = value; },
    type(value) { this.headers['Content-Type'] = value === '.js' ? 'application/javascript' : 'text/css'; },
    sendFile(value) { this.file = value; return 'sent'; }
  };
}
function request(pathname, accept = '', encoding = '') {
  return { method: 'GET', path: pathname, get(name) { return name === 'accept' ? accept : name === 'accept-encoding' ? encoding : ''; } };
}

test('serves WebP sibling for browsers that advertise WebP and keeps immutable product cache', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-luxe-assets-'));
  try {
    fs.mkdirSync(path.join(root, 'uploads/products'), { recursive: true });
    fs.writeFileSync(path.join(root, 'uploads/products/item.jpg'), 'jpeg');
    fs.writeFileSync(path.join(root, 'uploads/products/item.webp'), 'webp');
    const res = responseMock(); let nextCalled = false;
    const result = optimizedAssets(root)(request('/uploads/products/item.jpg', 'image/avif,image/webp,image/*'), res, () => { nextCalled = true; });
    assert.equal(result, 'sent'); assert.equal(nextCalled, false);
    assert.equal(res.file, path.join(root, 'uploads/products/item.webp'));
    assert.equal(res.headers.Vary, 'Accept'); assert.match(res.headers['Cache-Control'], /31536000/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('falls through to original image when WebP is not accepted or no sibling exists', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-luxe-assets-'));
  try {
    fs.mkdirSync(path.join(root, 'assets'), { recursive: true }); fs.writeFileSync(path.join(root, 'assets/logo.png'), 'png');
    const res = responseMock(); let nextCalled = false;
    optimizedAssets(root)(request('/assets/logo.png', 'image/png'), res, () => { nextCalled = true; });
    assert.equal(nextCalled, true); assert.equal(res.file, null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('serves Brotli sidecars with the original asset content type', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-luxe-assets-'));
  try {
    fs.mkdirSync(path.join(root, 'js'), { recursive: true }); fs.writeFileSync(path.join(root, 'js/app.js'), 'javascript'); fs.writeFileSync(path.join(root, 'js/app.js.br'), 'brotli');
    const res = responseMock();
    const result = optimizedAssets(root)(request('/js/app.js', '*/*', 'gzip, br'), res, () => assert.fail('next should not run'));
    assert.equal(result, 'sent'); assert.equal(res.file, path.join(root, 'js/app.js.br'));
    assert.equal(res.headers['Content-Encoding'], 'br'); assert.equal(res.headers['Content-Type'], 'application/javascript');
    assert.equal(res.headers.Vary, 'Accept-Encoding');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('does not serve files outside the storefront root', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-luxe-assets-'));
  try {
    const res = responseMock(); let nextCalled = false;
    optimizedAssets(root)(request('/../../etc/passwd', 'image/webp'), res, () => { nextCalled = true; });
    assert.equal(nextCalled, true); assert.equal(res.file, null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('catalogue cache has a local fallback and can be invalidated without Redis', async () => {
  const { STOREFRONT_CATALOGUE_KEY, getJson, setJson, invalidateStorefrontCatalogue } = require('../services/cache');
  await setJson(STOREFRONT_CATALOGUE_KEY, { products: [{ id: 42 }] }, 30);
  assert.deepEqual(await getJson(STOREFRONT_CATALOGUE_KEY), { products: [{ id: 42 }] });
  await invalidateStorefrontCatalogue();
  assert.equal(await getJson(STOREFRONT_CATALOGUE_KEY), null);
});

test('homepage catalogue keeps storefront card data but omits heavy detail-only fields', () => {
  const { compactHomeCatalogue } = require('../services/catalogue');
  const compact = compactHomeCatalogue({
    categories: ['All', 'Timepieces'],
    products: [{
      id: 7, name: 'Signature Timepiece', category: 'Timepieces', image: '/one.jpg',
      images: ['/one.jpg', '/two.jpg', '/three.jpg'], labels: ['new'], customLabels: ['Exclusive'],
      price: 5000, salePrice: 4500, regularPrice: 5000, available: true,
      variants: [{ id: 'v1', name: '40mm', salePrice: 4500 }], colors: ['Silver'],
      description: 'Long product detail', keyFeatures: ['Feature'], videos: ['/clip.mp4'],
      colorImages: { Silver: '/silver.jpg' }, gender: 'Unisex',
      attributes: { audience: 'Unisex', fragrance_type: 'Woody', private_field: 'omit' }
    }]
  });
  const product = compact.products[0];
  assert.deepEqual(compact.categories, ['All', 'Timepieces']);
  assert.deepEqual(product.images, ['/one.jpg', '/two.jpg']);
  assert.equal(product.image, '/one.jpg');
  assert.equal(product.description, ''); assert.deepEqual(product.keyFeatures, []); assert.deepEqual(product.videos, []);
  assert.deepEqual(product.colorImages, {}); assert.deepEqual(product.attributes, { audience: 'Unisex', fragrance_type: 'Woody' });
  assert.deepEqual(product.labels, ['new']); assert.deepEqual(product.customLabels, ['Exclusive']);
  assert.equal(product.gender, 'Unisex'); assert.equal(product.variants[0].name, '40mm');
});

test('catalogue invalidation clears both full and compact homepage cache entries', async () => {
  const { STOREFRONT_CATALOGUE_KEY, STOREFRONT_HOME_CATALOGUE_KEY, STOREFRONT_BRANDS_KEY, getJson, setJson, invalidateStorefrontCatalogue } = require('../services/cache');
  await setJson(STOREFRONT_CATALOGUE_KEY, { full: true }, 30);
  await setJson(STOREFRONT_HOME_CATALOGUE_KEY, { compact: true }, 30);
  await setJson(STOREFRONT_BRANDS_KEY, { brands: [{ name: 'Test' }] }, 30);
  assert.deepEqual(await getJson(STOREFRONT_CATALOGUE_KEY), { full: true });
  assert.deepEqual(await getJson(STOREFRONT_HOME_CATALOGUE_KEY), { compact: true });
  assert.deepEqual(await getJson(STOREFRONT_BRANDS_KEY), { brands: [{ name: 'Test' }] });
  await invalidateStorefrontCatalogue();
  assert.equal(await getJson(STOREFRONT_CATALOGUE_KEY), null);
  assert.equal(await getJson(STOREFRONT_HOME_CATALOGUE_KEY), null);
  assert.equal(await getJson(STOREFRONT_BRANDS_KEY), null);
});
