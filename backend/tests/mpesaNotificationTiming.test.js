const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Paystack/M-Pesa notifications are deferred until verified payment', () => {
  const source = fs.readFileSync(path.join(__dirname, '../routes/orders.js'), 'utf8');
  assert.match(source, /if \(createdOrder\.payment\.method !== 'paystack'\)/);
  assert.match(source, /sendPaidMpesaOrderNotifications\(paidOrder\)/);
  assert.match(source, /'payment\.status': 'paid'/);
});

test('pay-on-delivery notification dispatch remains on the original order-creation path', () => {
  const source = fs.readFileSync(path.join(__dirname, '../routes/orders.js'), 'utf8');
  const gate = source.indexOf("if (createdOrder.payment.method !== 'paystack')");
  const email = source.indexOf('sendOrderNotifications(notificationOrder, { trackingToken })', gate);
  const push = source.indexOf('sendOrderPushNotifications(notificationOrder)', gate);
  assert.ok(gate >= 0 && email > gate && push > gate);
});
