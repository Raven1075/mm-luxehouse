'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeOrderNumber, createTrackingToken, hashTrackingToken, isValidTrackingToken, buildPublicTrackingPayload } = require('../services/orderTracking');

test('normalizes an order number typed without dashes', () => {
  assert.equal(normalizeOrderNumber('mm261205abcde'), 'MM-261205-ABCDE');
});
test('normalizes pasted order numbers with spaces or extra separators', () => {
  assert.equal(normalizeOrderNumber(' MM - 261205 - ABCDE '), 'MM-261205-ABCDE');
});
test('keeps unknown formats intact for normal not-found handling', () => {
  assert.equal(normalizeOrderNumber('ORDER-123'), 'ORDER-123');
});


test('tracking tokens are cryptographically random, URL-safe, and 256-bit length', () => {
  const first = createTrackingToken();
  const second = createTrackingToken();
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  assert.equal(isValidTrackingToken(first), true);
  assert.equal(isValidTrackingToken('short-token'), false);
});

test('tracking token hashes are deterministic and do not equal the bearer token', () => {
  const token = createTrackingToken();
  const digest = hashTrackingToken(token);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(hashTrackingToken(token), digest);
  assert.notEqual(digest, token);
});

test('public tracking payload excludes customer contact and private order fields', () => {
  const payload = buildPublicTrackingPayload({
    orderNumber: 'MM-261205-ABCDE', status: 'processing', createdAt: new Date('2026-12-05T10:00:00Z'),
    updatedAt: new Date('2026-12-05T11:00:00Z'), customer: { name: 'Private Name', phone: '254700000000', email: 'private@example.com' },
    payment: { reference: 'secret-reference' }, notes: [{ body: 'internal note' }], statusHistory: []
  });
  assert.equal(payload.orderNumber, 'MM-261205-ABCDE');
  assert.equal('customer' in payload, false);
  assert.equal('payment' in payload, false);
  assert.equal('notes' in payload, false);
});


test('public tracking identifies orders automatically expired for unpaid status', () => {
  const expiredAt = new Date('2026-12-08T10:05:00Z');
  const payload = buildPublicTrackingPayload({
    orderNumber: 'MM-261208-ABCDE', status: 'cancelled',
    createdAt: new Date('2026-12-08T10:00:00Z'), updatedAt: expiredAt,
    payment: { status: 'expired', expiredAt }, statusHistory: []
  });
  assert.equal(payload.cancelled, true);
  assert.equal(payload.expired, true);
  assert.equal(payload.paymentStatus, 'expired');
  assert.equal(payload.expiredAt, expiredAt);
});
