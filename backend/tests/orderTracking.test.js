'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeOrderNumber } = require('../services/orderTracking');

test('normalizes an order number typed without dashes', () => {
  assert.equal(normalizeOrderNumber('mm261205abcde'), 'MM-261205-ABCDE');
});
test('normalizes pasted order numbers with spaces or extra separators', () => {
  assert.equal(normalizeOrderNumber(' MM - 261205 - ABCDE '), 'MM-261205-ABCDE');
});
test('keeps unknown formats intact for normal not-found handling', () => {
  assert.equal(normalizeOrderNumber('ORDER-123'), 'ORDER-123');
});
