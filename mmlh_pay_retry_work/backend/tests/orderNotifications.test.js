const test = require('node:test');
const assert = require('node:assert/strict');
const { orderSummary, orderHtml } = require('../services/orderNotifications');

const sample = {
  orderNumber: 'MM-261203-ABCDE', customer: { name: '<Client>', phone: '+254712345678', email: 'client@example.com' },
  items: [{ name: 'Watch', color: 'Black', variant: '40mm', qty: 2, unitPrice: 1000, lineTotal: 2000 }],
  subtotal: 2000, total: 2300,
  delivery: { locationName: 'Kilimani', fee: 300, estate: 'Example Estate' },
  payment: { method: 'pod', status: 'pay_on_delivery' }
};

test('order email content includes order and customer details', () => {
  const text = orderSummary(sample);
  assert.match(text, /MM-261203-ABCDE/);
  assert.match(text, /client@example\.com/);
  assert.match(text, /KES 2,300/);
});

test('order HTML escapes customer-provided content', () => {
  const html = orderHtml(sample, 'New order');
  assert.match(html, /&lt;Client&gt;/);
  assert.doesNotMatch(html, /<Client>/);
});
