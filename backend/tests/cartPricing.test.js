const test = require('node:test');
const assert = require('node:assert/strict');
const { variantFor, productPrice, usesVariations, resolveCartItem } = require('../../frontend/js/cart-pricing');

const standard = { id: 10, name: 'Standard item', available: true, price: 2500, salePrice: 2200, variationsEnabled: false, colors: ['Black'] };
const variable = { id: 11, name: 'Variable item', available: true, price: 1000, salePrice: 900, variationsEnabled: true, colors: ['Silver'], variants: [
  { id: 'small', name: 'Small', price: 1000, salePrice: 950 },
  { id: 'large', name: 'Large', price: 1500, salePrice: 1400 }
] };
const getProduct = id => ({ 10: standard, 11: variable, 12: { ...variable, id: 12, variants: undefined } })[id];

test('standard products use their own sale price without requiring a variation', () => {
  assert.equal(usesVariations(standard), false);
  assert.equal(variantFor(standard, 'Small'), null);
  assert.equal(productPrice(standard), 2200);
  assert.equal(resolveCartItem({ id: 10, qty: 2, color: 'Black' }, getProduct).lineTotal, 4400);
});

test('variable products use the exact selected variation price', () => {
  assert.equal(usesVariations(variable), true);
  assert.equal(variantFor(variable, 'Large').id, 'large');
  assert.equal(productPrice(variable, 'Large'), 1400);
  assert.equal(resolveCartItem({ id: 11, qty: 2, color: 'Silver', variant: 'Large' }, getProduct).lineTotal, 2800);
});

test('missing variation selection never falls back to base product price', () => {
  assert.equal(Number.isNaN(productPrice(variable)), true);
  assert.equal(Number.isNaN(productPrice(variable, 'Not an option')), true);
  const line = resolveCartItem({ id: 11, qty: 1, color: 'Silver' }, getProduct);
  assert.equal(line.valid, false);
  assert.match(line.reason, /valid purchase option/);
});

test('explicitly enabled product with missing variation configuration is rejected', () => {
  const product = { id: 12, name: 'Broken variable item', available: true, variationsEnabled: true, price: 100, salePrice: 90 };
  const result = resolveCartItem({ id: 12, qty: 1 }, () => product);
  assert.equal(result.valid, false);
  assert.match(result.reason, /not configured/);
});

test('legacy cart model field and legacy product models remain supported', () => {
  const legacy = { id: 13, name: 'Legacy item', available: true, price: 3000, salePrice: 2800, models: ['128 GB'], colors: ['Blue'] };
  const result = resolveCartItem({ id: 13, qty: 1, color: 'Blue', model: '128 GB' }, () => legacy);
  assert.equal(result.valid, true);
  assert.equal(result.unitPrice, 2800);
  assert.equal(result.item.variant, '128 GB');
});

test('malformed cart rows do not throw and are reported for review', () => {
  assert.equal(resolveCartItem(null, getProduct).valid, false);
  assert.equal(resolveCartItem({ id: 'bad', qty: 1 }, getProduct).valid, false);
  assert.equal(resolveCartItem({ id: 10, qty: 0 }, getProduct).valid, false);
  assert.equal(resolveCartItem({ id: 999, qty: 1 }, getProduct).valid, false);
});

test('legacy standard cart option is normalized away without changing the standard price', () => {
  const result = resolveCartItem({ id: 10, qty: 1, color: 'Black', variant: 'Standard' }, getProduct);
  assert.equal(result.valid, true);
  assert.equal(result.item.variant, '');
  assert.equal(result.unitPrice, 2200);
});

test('missing product records are handled safely by variation and price helpers', () => {
  assert.equal(variantFor(undefined, 'Large'), null);
  assert.equal(variantFor(null, 'Large'), null);
  assert.equal(Number.isNaN(productPrice(undefined, 'Large')), true);
  assert.equal(Number.isNaN(productPrice(null)), true);
});

test('sneaker sizes are mandatory even if the legacy variations flag is false', () => {
  const sneaker = { id: 14, name: 'Sneaker', category: 'Sneakers', available: true, variationsEnabled: false, price: 5000, salePrice: 5000, colors: ['White'], variants: [
    { id: '38', name: '38', price: 5000, salePrice: 5000 },
    { id: '39', name: '39', price: 5000, salePrice: 5000 }
  ] };
  assert.equal(usesVariations(sneaker), true);
  assert.equal(resolveCartItem({ id: 14, qty: 1, color: 'White' }, () => sneaker).valid, false);
  assert.equal(resolveCartItem({ id: 14, qty: 1, color: 'White', variant: '39' }, () => sneaker).valid, true);
});
