const test = require('node:test');
const assert = require('node:assert');
const { normaliseEmail, hashPassword, verifyPassword, createSessionToken, hashSessionToken } = require('../services/adminAuth');
const { catalogueFromProducts, publicProduct } = require('../services/catalogue');
const { canTransition, cleanNote } = require('../services/orderWorkflow');
const { quantities } = require('../services/inventory');

test('administrator passwords are salted and verifiable', async () => {
  const password = 'A strong administrator password';
  const hash = await hashPassword(password);
  assert.match(hash, /^scrypt\$/);
  assert.strictEqual(await verifyPassword(password, hash), true);
  assert.strictEqual(await verifyPassword('incorrect password', hash), false);
  await assert.rejects(() => hashPassword('too-short'));
});

test('administrator session tokens are unpredictable opaque values', () => {
  const token = createSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{64}$/);
  assert.notStrictEqual(hashSessionToken(token), token);
  assert.strictEqual(hashSessionToken(token), hashSessionToken(token));
});

test('administrator email addresses are normalized and validated', () => {
  assert.strictEqual(normaliseEmail(' Admin@MM-Luxe.test '), 'admin@mm-luxe.test');
  assert.strictEqual(normaliseEmail('not-an-email'), null);
});

test('database catalogue rows retain the storefront order contract', () => {
  const catalogue = catalogueFromProducts([{ legacyId: 42, slug: 'test-piece', name: 'Test Piece', categoryId: { name: 'Watches' }, price: 2500, tag: 'NEW', available: true, stockQuantity: 2, isNew: true, image: 'https://example.com/piece.jpg', description: 'A test product.', colors: ['Silver'], models: ['40 mm'] }]);
  assert.strictEqual(catalogue.getProductById(42).name, 'Test Piece');
  assert.strictEqual(catalogue.getProductById(42).category, 'Watches');
  assert.strictEqual(catalogue.getProductById(42).available, true);
});


test('storefront products preserve assigned promotional labels and gender specifications', () => {
  const product = publicProduct({
    legacyId: 73,
    slug: 'signature-fragrance',
    name: 'Signature Fragrance',
    categoryId: { name: 'Perfumes' },
    price: 4500,
    salePrice: 4200,
    image: 'https://example.com/fragrance.jpg',
    labels: ['new', 'limited'],
    customLabels: ['Exclusive', 'Almost Sold Out'],
    gender: 'Unisex',
    attributes: { audience: 'Unisex', volume: '100ml' }
  });
  assert.deepStrictEqual(product.labels, ['new', 'limited']);
  assert.deepStrictEqual(product.customLabels, ['Exclusive', 'Almost Sold Out']);
  assert.strictEqual(product.gender, 'Unisex');
  assert.strictEqual(product.category, 'Perfumes');
});

test('older storefront products without promotional labels remain valid', () => {
  const product = publicProduct({
    legacyId: 74,
    slug: 'classic-timepiece',
    name: 'Classic Timepiece',
    categoryId: { name: 'Watches' },
    price: 3200,
    image: 'https://example.com/timepiece.jpg'
  });
  assert.deepStrictEqual(product.labels, []);
  assert.deepStrictEqual(product.customLabels, []);
});

test('catalogue key features accept newline-delimited strings from older admin saves', () => {
  const product = publicProduct({
    legacyId: 18,
    slug: 'test-piece',
    name: 'Test Piece',
    categoryId: { name: 'Watches' },
    price: 2500,
    tag: 'NEW',
    available: true,
    stockQuantity: 2,
    image: 'https://example.com/piece.jpg',
    description: 'A test product.',
    keyFeatures: 'Water resistant\nScratch resistant\n\n'
  });
  assert.deepStrictEqual(product.keyFeatures, ['Water resistant', 'Scratch resistant']);
});

test('order workflow only permits forward operational transitions', () => {
  assert.strictEqual(canTransition('new', 'confirmed'), true);
  assert.strictEqual(canTransition('processing', 'dispatched'), true);
  assert.strictEqual(canTransition('dispatched', 'delivered'), true);
  assert.strictEqual(canTransition('delivered', 'processing'), false);
  assert.strictEqual(canTransition('cancelled', 'confirmed'), false);
  assert.strictEqual(cleanNote('  Delivery  \n  confirmed  '), 'Delivery confirmed');
});

test('inventory reservations aggregate product variants before decrementing stock', () => {
  const totals = quantities([{ productId: 4, qty: 1 }, { productId: 4, qty: 2 }, { productId: 6, qty: 3 }]);
  assert.strictEqual(totals.get(4), 3);
  assert.strictEqual(totals.get(6), 3);
});

test('catalogue products expose associated Brand records while preserving legacy brand names', () => {
  const associated = publicProduct({ legacyId: 43, slug: 'branded-piece', name: 'Branded Piece', categoryId: { name: 'Watches' }, price: 3000, available: true, stockQuantity: 2, image: 'https://example.com/branded.jpg', brand: 'Old display name', brandId: { _id: '507f1f77bcf86cd799439011', name: 'CASIO', slug: 'casio', active: true } });
  assert.strictEqual(associated.brand, 'CASIO');
  assert.strictEqual(associated.brandId, '507f1f77bcf86cd799439011');
  assert.strictEqual(associated.brandSlug, 'casio');

  const legacy = publicProduct({ legacyId: 44, slug: 'legacy-piece', name: 'Legacy Piece', categoryId: { name: 'Watches' }, price: 3000, available: true, stockQuantity: 2, image: 'https://example.com/legacy.jpg', brand: 'SEIKO', brandId: null });
  assert.strictEqual(legacy.brand, 'SEIKO');
  assert.strictEqual(legacy.brandId, null);
});

