const crypto = require('crypto');

const API_BASE = 'https://api.paystack.co';
const KES_SUBUNIT = 100;
const SHOP_FALLBACK_EMAIL = 'shop@mmluxe.co.ke';

function isConfigured() {
  return process.env.PAYSTACK_ENABLED === 'true' && Boolean(process.env.PAYSTACK_SECRET_KEY);
}

function toSubunits(amountKes) {
  const amount = Number(amountKes);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * KES_SUBUNIT))) {
    throw new TypeError('Payment amount must be a positive, valid KES amount.');
  }
  return Math.round(amount * KES_SUBUNIT);
}

// Paystack requires an email. When the customer leaves email blank, use the
// shop's configured contact address; never write this fallback into customer.email.
function paymentEmail(customerEmail) {
  const supplied = typeof customerEmail === 'string' ? customerEmail.trim() : '';
  return supplied || SHOP_FALLBACK_EMAIL;
}

function safeHexEqual(expectedHex, providedHex) {
  if (!/^[a-f0-9]{128}$/i.test(String(providedHex || ''))) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const provided = Buffer.from(String(providedHex), 'hex');
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

// Modern Paystack-Signature: t=<unix-seconds>,v1=<key-id>:<hex-hmac>.
// Keep the deprecated X-Paystack-Signature format during migration.
function verifyWebhookSignature(rawBody, modernHeader, legacyHeader, options = {}) {
  if (!Buffer.isBuffer(rawBody)) return false;
  const webhookSecret = options.webhookSecret ?? process.env.PAYSTACK_WEBHOOK_SECRET;
  const secretKey = options.secretKey ?? process.env.PAYSTACK_SECRET_KEY;
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (modernHeader && webhookSecret) {
    const parts = String(modernHeader).split(',').map(part => part.trim());
    const timestamps = parts.filter(part => /^t=/.test(part));
    const signatures = parts.filter(part => /^v1=/.test(part));
    if (timestamps.length === 1 && signatures.length > 0) {
      const timestampText = timestamps[0].slice(2);
      const timestamp = Number(timestampText);
      if (/^\d{1,12}$/.test(timestampText) && Number.isSafeInteger(timestamp) &&
          Math.abs(nowSeconds - timestamp) <= 300) {
        const expected = crypto.createHmac('sha512', webhookSecret)
          .update(`${timestamp}.`).update(rawBody).digest('hex');
        for (const entry of signatures) {
          const candidate = entry.slice(3);
          const separator = candidate.indexOf(':');
          if (separator < 1) continue;
          const keyId = candidate.slice(0, separator);
          const signature = candidate.slice(separator + 1);
          if (!/^[a-zA-Z0-9_-]{1,100}$/.test(keyId)) continue;
          if (safeHexEqual(expected, signature)) return true;
        }
      }
    }
  }

  if (legacyHeader && secretKey) {
    const expected = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');
    if (safeHexEqual(expected, String(legacyHeader).trim())) return true;
  }
  return false;
}

async function requestPaystack(path, options = {}) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new Error('Paystack is not configured.');
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(12000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== true) {
    const error = new Error(payload.message || `Paystack request failed (${response.status}).`);
    error.providerRejected = response.status >= 400 && response.status < 500;
    error.statusCode = response.status;
    throw error;
  }
  return payload.data || {};
}

async function initiateMpesaCharge({ amountKes, phone, email, orderNumber, reference }) {
  const data = await requestPaystack('/charge', {
    method: 'POST',
    body: JSON.stringify({
      amount: toSubunits(amountKes),
      email: paymentEmail(email, orderNumber),
      currency: 'KES',
      reference,
      mobile_money: { phone, provider: 'mpesa' },
      metadata: { order_number: orderNumber, integration: 'mmlh_storefront' }
    })
  });
  if (!data.reference) throw new Error('Paystack did not return a transaction reference.');
  return {
    reference: String(data.reference),
    status: String(data.status || 'pending'),
    displayText: String(data.display_text || 'Check your phone and approve the M-Pesa payment request.')
  };
}

async function verifyTransaction(reference) {
  if (!/^[a-zA-Z0-9._=-]{6,100}$/.test(String(reference || ''))) throw new TypeError('Invalid Paystack reference.');
  return requestPaystack(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
}

module.exports = { isConfigured, toSubunits, paymentEmail, verifyWebhookSignature, initiateMpesaCharge, verifyTransaction };
