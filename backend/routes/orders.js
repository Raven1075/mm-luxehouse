const express = require('express');
const crypto = require('crypto');
const Order = require('../models/Order');
const DeliveryLocation = require('../models/DeliveryLocation');
const { loadSettings } = require('../services/settings');
const { publicLocation } = require('../services/delivery');
const { matchGpsToDeliveryArea } = require('../services/deliveryGeocoder');
const { buildOrder } = require('../services/orderBuilder');
const { loadStorefrontCatalogue } = require('../services/catalogue');
const { findOrCreateCustomer, recordCustomerOrder } = require('../services/customers');
const { reserveInventory, releaseInventory } = require('../services/inventory');
const { invalidateStorefrontCatalogue } = require('../services/cache');
const { sendOrderNotifications } = require('../services/orderNotifications');
const { sendOrderPushNotifications } = require('../services/orderPushNotifications');
const { normalizeOrderNumber } = require('../services/orderTracking');
const paystack = require('../services/paystack');

const router = express.Router();

// Keep order creation tightly rate-limited. Tracking has its own slightly
// higher allowance so automatic status refreshes do not block checkout.
const hits = new Map();
const trackingHits = new Map();
function createOrderLimiter(req, res, next) {
  const now = Date.now();
  const recent = (hits.get(req.ip) || []).filter(time => now - time < 600000);
  if (recent.length >= 12) return res.status(429).json({ error: 'too_many_requests', message: 'Too many attempts. Please wait a few minutes and try again.' });
  recent.push(now); hits.set(req.ip, recent);
  next();
}
function trackingLimiter(req, res, next) {
  const now = Date.now();
  const recent = (trackingHits.get(req.ip) || []).filter(time => now - time < 600000);
  if (recent.length >= 600) return res.status(429).json({ error: 'too_many_requests', message: 'Too many tracking refreshes. Please wait a few minutes and try again.' });
  recent.push(now); trackingHits.set(req.ip, recent);
  next();
}

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function newOrderNumber() {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }).replace(/-/g, '').slice(2);
  const suffix = Array.from({ length: 5 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return `MM-${day}-${suffix}`;
}

const CUSTOMER_STATUS = [
  { key: 'new', label: 'Order placed', description: 'We have received your order.' },
  { key: 'confirmed', label: 'Order confirmed', description: 'Your order has been confirmed.' },
  { key: 'processing', label: 'Processing', description: 'Your order is being prepared.' },
  { key: 'dispatched', label: 'Dispatched', description: 'Your order has left us.' },
  { key: 'delivered', label: 'Delivered', description: 'Your order has been delivered.' }
];

function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  else if (digits.length === 9) digits = `254${digits}`;
  return digits;
}

// Public order lookup. Customers must provide both their order number and
// the email address or phone number used at checkout. Never return private
// delivery addresses, payment references, internal notes, or customer details.
router.post('/track', trackingLimiter, async (req, res, next) => {
  try {
    const orderNumber = normalizeOrderNumber(req.body?.orderNumber);
    const contact = typeof req.body?.contact === 'string' ? req.body.contact.trim().slice(0, 120) : '';
    if (!orderNumber || !contact) return res.status(400).json({ message: 'Enter your order number and checkout email or phone number.' });
    const order = await Order.findOne({ orderNumber }).select('orderNumber customer status createdAt updatedAt statusHistory delivery.courierName delivery.trackingReference delivery.trackingUrl delivery.customerUpdate').lean();
    const emailMatch = contact.includes('@') && String(order?.customer?.email || '').trim().toLowerCase() === contact.toLowerCase();
    const phoneMatch = !contact.includes('@') && normalizePhone(order?.customer?.phone) === normalizePhone(contact) && normalizePhone(contact).length >= 9;
    if (!order || (!emailMatch && !phoneMatch)) return res.status(404).json({ message: 'We could not find an order with those details. Check them and try again.' });

    const history = new Map();
    for (const entry of order.statusHistory || []) {
      if (entry.to && entry.createdAt) history.set(entry.to, entry.createdAt);
    }
    const steps = CUSTOMER_STATUS.map((step, index) => {
      const currentIndex = CUSTOMER_STATUS.findIndex(item => item.key === order.status);
      const cancelled = order.status === 'cancelled';
      const done = !cancelled && currentIndex >= index;
      let at = step.key === 'new' ? order.createdAt : history.get(step.key) || null;
      return { key: step.key, label: step.label, description: step.description, completed: done, current: !cancelled && order.status === step.key, at: done ? at : null };
    });
    const payload = {
      orderNumber: order.orderNumber,
      status: order.status,
      placedAt: order.createdAt,
      updatedAt: order.updatedAt,
      steps,
      cancelled: order.status === 'cancelled',
      statusUpdatedAt: history.get(order.status) || order.updatedAt
    };
    if (order.status === 'dispatched' || order.status === 'delivered') {
      payload.delivery = {
        courierName: order.delivery?.courierName || null,
        trackingReference: order.delivery?.trackingReference || null,
        trackingUrl: order.delivery?.trackingUrl || null,
        customerUpdate: order.delivery?.customerUpdate || null
      };
    }
    res.set('Cache-Control', 'no-store');
    res.json({ order: payload });
  } catch (error) { next(error); }
});

router.get('/payment-config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ mpesaOnlineEnabled: paystack.isConfigured() });
});

async function applyVerifiedPaystackTransaction(order, transaction) {
  if (!order || !transaction) return { updated: false, reason: 'missing_order_or_transaction' };
  const reference = String(transaction.reference || '');
  if (!reference || reference !== String(order.payment?.reference || '')) return { updated: false, reason: 'reference_mismatch' };
  if (Number(transaction.amount) !== Math.round(Number(order.total) * 100) || transaction.currency !== 'KES') {
    console.error(`[paystack] amount/currency mismatch for order ${order.orderNumber}`);
    return { updated: false, reason: 'amount_or_currency_mismatch' };
  }
  if (transaction.channel !== 'mobile_money') {
    console.error(`[paystack] unexpected channel for order ${order.orderNumber}: ${transaction.channel}`);
    return { updated: false, reason: 'unexpected_channel' };
  }

  if (transaction.status === 'success') {
    const result = await Order.updateOne(
      { _id: order._id, 'payment.method': 'paystack', 'payment.status': { $in: ['pending', 'awaiting_delivery_confirmation'] }, 'payment.reference': reference },
      { $set: { 'payment.status': 'paid', 'payment.channel': 'mobile_money', 'payment.paidAt': transaction.paid_at ? new Date(transaction.paid_at) : new Date(), 'payment.failureReason': '' } }
    );
    return { updated: result.modifiedCount === 1, status: 'paid' };
  }

  if (['failed', 'abandoned', 'reversed'].includes(String(transaction.status || '').toLowerCase())) {
    const result = await Order.updateOne(
      { _id: order._id, 'payment.method': 'paystack', 'payment.status': { $in: ['pending', 'awaiting_delivery_confirmation'] }, 'payment.reference': reference },
      { $set: { 'payment.status': 'failed', 'payment.failureReason': String(transaction.gateway_response || transaction.message || 'M-Pesa payment was not completed.').slice(0, 300) } }
    );
    if (result.modifiedCount === 1) await releaseInventory((order.items || []).map(item => ({ legacyId: item.productId, quantity: Number(item.qty) || 0 })));
    return { updated: result.modifiedCount === 1, status: 'failed' };
  }
  return { updated: false, status: 'pending' };
}

router.post('/webhooks/paystack', async (req, res) => {
  if (!paystack.verifyWebhookSignature(req.rawBody, req.get('x-paystack-signature'))) {
    return res.status(401).json({ message: 'Invalid webhook signature.' });
  }
  const event = req.body || {};
  if (event.event !== 'charge.success' && event.event !== 'charge.failed') return res.status(200).json({ received: true });
  const reference = String(event.data?.reference || '');
  if (!reference) return res.status(400).json({ message: 'Missing transaction reference.' });
  try {
    const order = await Order.findOne({ 'payment.method': 'paystack', 'payment.reference': reference });
    if (!order) return res.status(500).json({ message: 'Order reference not available yet. Retry webhook.' });
    // Never trust the event body alone. Re-query Paystack before changing order state.
    const transaction = await paystack.verifyTransaction(reference);
    const result = await applyVerifiedPaystackTransaction(order, transaction);
    if (result.reason) return res.status(400).json({ message: 'Transaction did not match the order.' });
    return res.status(200).json({ received: true, paymentStatus: result.status || 'pending' });
  } catch (error) {
    console.error('[paystack] webhook processing failed:', error.message);
    return res.status(500).json({ message: 'Webhook processing failed. Please retry.' });
  }
});

router.get('/payment-status/:orderNumber', trackingLimiter, async (req, res, next) => {
  try {
    const orderNumber = normalizeOrderNumber(req.params.orderNumber);
    const phone = normalizePhone(req.query.phone);
    if (!orderNumber || !phone) return res.status(400).json({ message: 'Valid order number and checkout phone are required.' });
    let order = await Order.findOne({ orderNumber }).select('orderNumber customer.phone total payment status').lean();
    if (!order || normalizePhone(order.customer?.phone) !== phone || order.payment?.method !== 'paystack') {
      return res.status(404).json({ message: 'Payment status could not be found for those details.' });
    }
    if (order.payment.status === 'pending' && order.payment.reference && order.payment.initiatedAt && Date.now() - new Date(order.payment.initiatedAt).getTime() >= 180000) {
      const lastVerified = order.payment.lastVerifiedAt ? new Date(order.payment.lastVerifiedAt).getTime() : 0;
      if (Date.now() - lastVerified >= 30000) {
        await Order.updateOne({ _id: order._id, 'payment.status': 'pending' }, { $set: { 'payment.lastVerifiedAt': new Date() } });
        try {
          const transaction = await paystack.verifyTransaction(order.payment.reference);
          await applyVerifiedPaystackTransaction(order, transaction);
          order = await Order.findById(order._id).select('orderNumber customer.phone total payment status').lean();
        } catch (error) {
          console.warn('[paystack] delayed payment verification failed:', error.message);
        }
      }
    }
    res.set('Cache-Control', 'no-store');
    res.json({ orderNumber: order.orderNumber, paymentStatus: order.payment.status, orderStatus: order.status });
  } catch (error) { next(error); }
});

router.post('/', createOrderLimiter, async (req, res, next) => {
  let reserved = [];
  let createdOrder = null;
  try {
    const [rows, settings, catalogue] = await Promise.all([DeliveryLocation.find({ active: true }).lean(), loadSettings(), loadStorefrontCatalogue()]);
    const locations = new Map(rows.map(row => [row.slug, publicLocation(row, settings)]));

    const gps = req.body && req.body.delivery && req.body.delivery.gps;
    const gpsMatch = gps && req.body.delivery.source === 'gps'
      ? await matchGpsToDeliveryArea({ latitude: gps.latitude, longitude: gps.longitude, accuracy: gps.accuracy, locations: rows, settings })
      : null;

    const result = buildOrder(req.body, { catalogue, locations, gpsMatch });
    if (result.errors) return res.status(400).json({ error: 'invalid_order', errors: result.errors });
    if (result.priceChanged) return res.status(409).json({ error: 'price_changed', message: 'Prices or the delivery fee changed. Please review your order total.', quote: result.quote });
    if (result.draft.payment.method === 'paystack' && !paystack.isConfigured()) {
      return res.status(503).json({ message: 'Online M-Pesa payments are temporarily unavailable. Please try again later.' });
    }

    const customer = await findOrCreateCustomer(result.draft.customer);
    reserved = await reserveInventory(result.draft.items);
    if (reserved === false) return res.status(409).json({ error: 'out_of_stock', message: 'One or more items just sold out. Please review your bag.' });

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const orderNumber = newOrderNumber();
        const draft = { ...result.draft, customerId: customer._id, orderNumber };
        if (draft.payment.method === 'paystack') draft.payment.initiatedAt = new Date();
        createdOrder = await Order.create(draft);
        break;
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }
    if (!createdOrder) throw new Error('Could not allocate an order number');

    await invalidateStorefrontCatalogue();
    await recordCustomerOrder(customer._id, createdOrder.total).catch(error => console.error('[customer] order statistics update failed:', error.message));
    sendOrderNotifications(createdOrder.toObject()).catch(error => console.error('[order-email] notification processing failed:', error.message));
    sendOrderPushNotifications(createdOrder.toObject()).catch(error => console.error('[order-push] notification processing failed:', error.message));

    let paymentInstruction = null;
    if (createdOrder.payment.method === 'paystack') {
      let chargeRequestStarted = false;
      try {
        // Persist our own reference before the network call so a timeout can
        // still be reconciled by webhook or Verify Transaction.
        const expectedReference = `mmlh-${createdOrder.orderNumber.toLowerCase()}`;
        createdOrder.payment.reference = expectedReference;
        createdOrder.payment.channel = 'mobile_money';
        await createdOrder.save();
        chargeRequestStarted = true;
        const charge = await paystack.initiateMpesaCharge({
          amountKes: createdOrder.total,
          phone: createdOrder.customer.phone,
          email: createdOrder.customer.email,
          orderNumber: createdOrder.orderNumber,
          reference: expectedReference
        });
        if (charge.reference !== expectedReference) throw new Error('Paystack returned a different transaction reference.');
        createdOrder.payment.reference = charge.reference;
        createdOrder.payment.channel = 'mobile_money';
        await createdOrder.save();
        paymentInstruction = charge.displayText;
        if (['failed', 'timeout'].includes(charge.status.toLowerCase())) {
          createdOrder.payment.status = 'failed';
          createdOrder.payment.failureReason = charge.displayText.slice(0, 300);
          await createdOrder.save();
          await releaseInventory(reserved);
        } else if (charge.status.toLowerCase() === 'success') {
          const transaction = await paystack.verifyTransaction(charge.reference);
          await applyVerifiedPaystackTransaction(createdOrder, transaction);
          createdOrder = await Order.findById(createdOrder._id);
        }
      } catch (error) {
        if (error.providerRejected || !chargeRequestStarted) {
          createdOrder.payment.status = 'failed';
          createdOrder.payment.failureReason = error.message.slice(0, 300);
          await createdOrder.save();
          await releaseInventory(reserved);
          return res.status(502).json({ message: 'Paystack could not start the M-Pesa request. No payment has been confirmed. Please try again.' });
        }
        // A network timeout can happen after the provider has accepted a charge.
        // Keep the order pending and stock reserved; never risk a duplicate charge.
        console.error('[paystack] charge outcome uncertain:', error.message);
        paymentInstruction = 'We could not confirm whether the M-Pesa prompt was sent. Check your phone before trying again. Keep your order number and contact support if no prompt arrives.';
      }
    }

    const plain = createdOrder.toObject();
    if (plain.payment) delete plain.payment.reference;
    return res.status(201).json({ order: plain, ...(paymentInstruction ? { paymentInstruction } : {}) });
  } catch (error) {
    if (!createdOrder && Array.isArray(reserved) && reserved.length) await releaseInventory(reserved).catch(() => {});
    next(error);
  }
});

module.exports = router;
