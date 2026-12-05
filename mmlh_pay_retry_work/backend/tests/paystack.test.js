const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { toSubunits, paymentEmail, verifyWebhookSignature } = require('../services/paystack');

test('Paystack KES amounts are converted to cents', () => {
  assert.equal(toSubunits(5000), 500000);
  assert.equal(toSubunits(3), 300);
  assert.throws(() => toSubunits(0), /positive/);
  assert.throws(() => toSubunits(-1), /positive/);
});

test('missing customer email uses the M&M Luxe House shop email', () => {
  assert.equal(paymentEmail(''), 'shop@mmluxe.co.ke');
  assert.equal(paymentEmail(null), 'shop@mmluxe.co.ke');
  assert.equal(paymentEmail('  '), 'shop@mmluxe.co.ke');
  assert.equal(paymentEmail('customer@example.com'), 'customer@example.com');
});

test('Paystack webhook signature uses HMAC SHA-512 and rejects invalid signatures', () => {
  const raw = Buffer.from('{"event":"charge.success"}');
  const secret = 'test-secret';
  const signature = crypto.createHmac('sha512', secret).update(raw).digest('hex');
  assert.equal(verifyWebhookSignature(raw, signature, secret), true);
  assert.equal(verifyWebhookSignature(raw, '0'.repeat(128), secret), false);
  assert.equal(verifyWebhookSignature(Buffer.from('{}'), signature, secret), false);
  assert.equal(verifyWebhookSignature(raw, signature, ''), false);
});

test('M-Pesa charge sends KES cents, customer phone, provider code and stable order reference', async () => {
  const { initiateMpesaCharge } = require('../services/paystack');
  const previousKey = process.env.PAYSTACK_SECRET_KEY;
  const previousFetch = global.fetch;
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit';
  let captured;
  global.fetch = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => ({ status: true, data: { reference: 'mmlh-mm-261205-ab234', status: 'pay_offline', display_text: 'Check your phone.' } }) };
  };
  try {
    const result = await initiateMpesaCharge({ amountKes: 1250, phone: '+254712345678', email: '', orderNumber: 'MM-261205-AB234', reference: 'mmlh-mm-261205-ab234' });
    assert.equal(captured.url, 'https://api.paystack.co/charge');
    assert.equal(captured.options.method, 'POST');
    assert.equal(captured.body.amount, 125000);
    assert.equal(captured.body.currency, 'KES');
    assert.deepEqual(captured.body.mobile_money, { phone: '+254712345678', provider: 'mpesa' });
    assert.equal(captured.body.reference, 'mmlh-mm-261205-ab234');
    assert.equal(captured.body.email, 'shop@mmluxe.co.ke');
    assert.equal(result.status, 'pay_offline');
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = previousKey;
  }
});
