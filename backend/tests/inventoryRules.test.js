const test = require('node:test');
const assert = require('node:assert/strict');
const { hasTrackedStock } = require('../services/inventoryRules');

test('legacy products with null or undefined stock remain untracked', () => {
  assert.equal(hasTrackedStock({ stockQuantity: null }), false);
  assert.equal(hasTrackedStock({}), false);
  assert.equal(hasTrackedStock(null), false);
});

test('zero and positive quantities are tracked stock values', () => {
  assert.equal(hasTrackedStock({ stockQuantity: 0 }), true);
  assert.equal(hasTrackedStock({ stockQuantity: 8 }), true);
});
