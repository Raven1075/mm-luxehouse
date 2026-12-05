const test = require('node:test');
const assert = require('node:assert/strict');
const { categoryCode } = require('../services/productSku');

test('product code category prefixes are stable and readable', () => {
  assert.equal(categoryCode('Watches'), 'WT');
  assert.equal(categoryCode('Perfumes'), 'SC');
  assert.equal(categoryCode('Scents'), 'SC');
  assert.equal(categoryCode('Leather Accessories'), 'LA');
  assert.equal(categoryCode('Accessories'), 'AC');
});
