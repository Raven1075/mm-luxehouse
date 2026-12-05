const test = require('node:test');
const assert = require('node:assert/strict');
const { buildOrderNotificationPayload } = require('../services/orderPushPayload');

test('new order push notification opens the matching order detail route', () => {
  const payload = buildOrderNotificationPayload({
    _id: '65a1b2c3d4e5f67890123456',
    orderNumber: 'MML-1008',
    customer: { name: 'Test Customer' },
    total: 1250
  });
  assert.equal(payload.url, '/#/orders/65a1b2c3d4e5f67890123456');
  assert.equal(payload.tag, 'order-MML-1008');
  assert.match(payload.body, /MML-1008/);
});

test('order push payload rejects a missing or malformed order ID', () => {
  assert.throws(() => buildOrderNotificationPayload({ orderNumber: 'MML-1009' }), /valid order ID/);
  assert.throws(() => buildOrderNotificationPayload({ _id: 'not-an-object-id' }), /valid order ID/);
});
