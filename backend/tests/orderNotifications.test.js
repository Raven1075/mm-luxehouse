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


test('customer confirmation HTML includes the private tracking link when supplied', () => {
  const html = orderHtml(sample, 'Thank you for your order', 'https://mmluxe.co.ke/track-order.html#token=Abc123');
  assert.match(html, /Track your order/);
  assert.match(html, /https:\/\/mmluxe\.co\.ke\/track-order\.html#token=Abc123/);
  assert.match(html, /will not need to enter your details again/);
});

test('merchant order HTML does not include a customer bearer tracking link by default', () => {
  const html = orderHtml(sample, 'New order');
  assert.doesNotMatch(html, /#token=/);
});

test('customer confirmation email sends the token link in HTML and plain text', async () => {
  const { sendOrderNotifications } = require('../services/orderNotifications');
  const previous = {
    key: process.env.RESEND_API_KEY,
    from: process.env.RESEND_FROM_EMAIL,
    merchant: process.env.ORDER_NOTIFICATION_EMAIL,
    fetch: global.fetch
  };
  const requests = [];
  process.env.RESEND_API_KEY = 'test-key';
  process.env.RESEND_FROM_EMAIL = 'M&M Luxe House <shop@mmluxe.co.ke>';
  delete process.env.ORDER_NOTIFICATION_EMAIL;
  global.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ id: 'email-test' }) };
  };
  try {
    const token = 'A'.repeat(43);
    const results = await sendOrderNotifications(sample, { trackingToken: token });
    assert.equal(results.length, 1);
    assert.equal(results[0].recipient, 'customer');
    assert.equal(results[0].sent, true);
    assert.match(requests[0].html, new RegExp(`#token=${token}`));
    assert.match(requests[0].text, new RegExp(`#token=${token}`));
  } finally {
    global.fetch = previous.fetch;
    if (previous.key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previous.key;
    if (previous.from === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = previous.from;
    if (previous.merchant === undefined) delete process.env.ORDER_NOTIFICATION_EMAIL; else process.env.ORDER_NOTIFICATION_EMAIL = previous.merchant;
  }
});
