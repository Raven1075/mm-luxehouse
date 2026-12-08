const express = require('express');
const crypto = require('crypto');
const Order = require('../models/Order');
const PaystackWebhookEvent = require('../models/PaystackWebhookEvent');
const DeliveryLocation = require('../models/DeliveryLocation');
const { loadSettings } = require('../services/settings');
const { publicLocation } = require('../services/delivery');
const { matchGpsToDeliveryArea } = require('../services/deliveryGeocoder');
const { buildOrder, normalisePhone } = require('../services/orderBuilder');
const { loadStorefrontCatalogue } = require('../services/catalogue');
const { findOrCreateCustomer, recordCustomerOrder } = require('../services/customers');
const { reserveInventory, releaseInventory } = require('../services/inventory');
const { invalidateStorefrontCatalogue } = require('../services/cache');
const { sendOrderNotifications } = require('../services/orderNotifications');
const { sendOrderPushNotifications } = require('../services/orderPushNotifications');
const { normalizeOrderNumber, createTrackingToken, hashTrackingToken, isValidTrackingToken, buildPublicTrackingPayload } = require('../services/orderTracking');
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
    const order = await Order.findOne({ orderNumber }).select('orderNumber customer status createdAt updatedAt statusHistory payment.status payment.expiredAt delivery.courierName delivery.trackingReference delivery.trackingUrl delivery.customerUpdate').lean();
    const emailMatch = contact.includes('@') && String(order?.customer?.email || '').trim().toLowerCase() === contact.toLowerCase();
    const phoneMatch = !contact.includes('@') && normalizePhone(order?.customer?.phone) === normalizePhone(contact) && normalizePhone(contact).length >= 9;
    if (!order || (!emailMatch && !phoneMatch)) return res.status(404).json({ message: 'We could not find an order with those details. Check them and try again.' });

    const payload = buildPublicTrackingPayload(order);
    res.set('Cache-Control', 'no-store');
    res.json({ order: payload });
  } catch (error) { next(error); }
});


// Bearer-link tracking for customers arriving from their order confirmation email.
// The token is random, stored only as a SHA-256 digest, and grants read-only access
// to the same limited public tracking payload as the manual lookup.
router.post('/track/access', trackingLimiter, async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    if (!isValidTrackingToken(token)) return res.status(404).json({ message: 'This tracking link is invalid or has expired.' });
    const tokenHash = hashTrackingToken(token);
    const order = await Order.findOne({ $or: [{ trackingTokenHash: tokenHash }, { emailTrackingTokenHash: tokenHash }] })
      .select('orderNumber status createdAt updatedAt statusHistory payment.status payment.expiredAt delivery.courierName delivery.trackingReference delivery.trackingUrl delivery.customerUpdate')
      .lean();
    if (!order) return res.status(404).json({ message: 'This tracking link is invalid or has expired.' });
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.json({ order: buildPublicTrackingPayload(order) });
  } catch (error) { next(error); }
});

router.get('/payment-config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ mpesaOnlineEnabled: paystack.isConfigured() });
});

async function sendPaidMpesaOrderNotifications(order) {
  if (!order || order.payment?.method !== 'paystack' || order.payment?.status !== 'paid') return;
  const now = new Date();
  const claimed = await Order.findOneAndUpdate({
    _id: order._id,
    'payment.method': 'paystack',
    'payment.status': 'paid',
    $or: [
      { 'notifications.paymentConfirmationStatus': 'pending' },
      { 'notifications.paymentConfirmationStatus': { $exists: false } },
      { 'notifications.paymentConfirmationStatus': 'sending', 'notifications.paymentConfirmationClaimedAt': { $lte: new Date(now.getTime() - 5 * 60 * 1000) } }
    ]
  }, { $set: { 'notifications.paymentConfirmationStatus': 'sending', 'notifications.paymentConfirmationClaimedAt': now } }, { new: true });
  if (!claimed) return;

  try {
    // Generate the private tracking link only after payment is verified. The
    // raw token is sent once; only its SHA-256 hash is stored on the order.
    const trackingToken = createTrackingToken();
    claimed.emailTrackingTokenHash = hashTrackingToken(trackingToken);
    await claimed.save();
    const notificationOrder = claimed.toObject();
    delete notificationOrder.trackingTokenHash;
    delete notificationOrder.emailTrackingTokenHash;
    if (notificationOrder.payment) delete notificationOrder.payment.phone;
    const [emailResults] = await Promise.all([
      sendOrderNotifications(notificationOrder, { trackingToken }),
      sendOrderPushNotifications(notificationOrder)
    ]);
    if (emailResults.some(result => !result.sent)) {
      throw new Error('One or more payment-confirmation emails could not be delivered.');
    }
    await Order.updateOne({ _id: claimed._id, 'notifications.paymentConfirmationStatus': 'sending' }, {
      $set: { 'notifications.paymentConfirmationStatus': 'sent', 'notifications.paymentConfirmationSentAt': new Date() },
      $unset: { 'notifications.paymentConfirmationClaimedAt': 1 }
    });
  } catch (error) {
    // Leave a stale sending claim to be recovered by a later verified-payment
    // reconciliation, without ever notifying before payment is confirmed.
    console.error('[order-notification] paid M-Pesa notification failed:', error.message);
    await Order.updateOne({ _id: claimed._id, 'notifications.paymentConfirmationStatus': 'sending' }, {
      $set: { 'notifications.paymentConfirmationClaimedAt': new Date(0) }
    }).catch(() => {});
  }
}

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
      { _id: order._id, status: { $ne: 'cancelled' }, 'payment.method': 'paystack', 'payment.status': { $in: ['pending', 'awaiting_delivery_confirmation'] }, 'payment.reference': reference },
      { $set: { 'payment.status': 'paid', 'payment.channel': 'mobile_money', 'payment.paidAt': transaction.paid_at ? new Date(transaction.paid_at) : new Date(), 'payment.failureReason': '' } }
    );
    if (result.modifiedCount !== 1) {
      const current = await Order.findById(order._id).select('status payment.status').lean();
      if (current?.status === 'cancelled' || ['cancelled', 'expired'].includes(current?.payment?.status)) {
        await Order.updateOne({ _id: order._id, 'payment.reference': reference }, { $set: {
          'payment.lateSuccessAt': transaction.paid_at ? new Date(transaction.paid_at) : new Date(),
          'payment.lateSuccessAmount': Number(transaction.amount) / 100,
          'payment.lateSuccessReference': reference
        } });
        console.error(`[paystack] LATE PAYMENT requires reconciliation for cancelled/expired order ${order.orderNumber} (${reference}).`);
        return { updated: false, status: current.payment.status, latePayment: true };
      }
    }
    const paidOrder = await Order.findById(order._id);
    if (paidOrder?.payment?.status === 'paid') await sendPaidMpesaOrderNotifications(paidOrder);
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

async function processPaystackWebhookEvent(eventRecord) {
  const event = eventRecord.payload || {};
  if (event.event !== 'charge.success' && event.event !== 'charge.failed') {
    await PaystackWebhookEvent.updateOne({ _id: eventRecord._id }, { $set: { status: 'ignored', processedAt: new Date() } });
    return;
  }
  const reference = String(event.data?.reference || '');
  const order = await Order.findOne({ 'payment.method': 'paystack', 'payment.reference': reference });
  if (!order) throw new Error('Order reference not available yet.');
  // The webhook payload is only a notification. Verify directly with Paystack.
  const transaction = await paystack.verifyTransaction(reference);
  const result = await applyVerifiedPaystackTransaction(order, transaction);
  if (result.reason) throw new Error(`Transaction validation failed: ${result.reason}`);
  await PaystackWebhookEvent.updateOne({ _id: eventRecord._id }, {
    $set: { status: 'processed', processedAt: new Date(), lastError: '' }
  });
}

async function processPendingPaystackWebhooks() {
  // Claim one event at a time. Stale processing claims are recoverable after a crash.
  for (let count = 0; count < 10; count += 1) {
    const now = new Date();
    const eventRecord = await PaystackWebhookEvent.findOneAndUpdate({
      $or: [
        { status: 'pending', nextAttemptAt: { $lte: now } },
        { status: 'processing', updatedAt: { $lte: new Date(now.getTime() - 2 * 60 * 1000) } }
      ]
    }, { $set: { status: 'processing' }, $inc: { attempts: 1 } }, {
      sort: { createdAt: 1 }, new: true
    });
    if (!eventRecord) break;
    try {
      await processPaystackWebhookEvent(eventRecord);
    } catch (error) {
      const attempts = Number(eventRecord.attempts || 1);
      const terminal = attempts >= 12;
      const delayMs = Math.min(15 * 60 * 1000, 5000 * (2 ** Math.min(attempts - 1, 8)));
      await PaystackWebhookEvent.updateOne({ _id: eventRecord._id }, {
        $set: {
          status: terminal ? 'ignored' : 'pending',
          nextAttemptAt: new Date(Date.now() + delayMs),
          lastError: String(error.message || 'Webhook processing failed').slice(0, 500)
        }
      });
      console.error(`[paystack] durable webhook processing ${terminal ? 'stopped' : 'will retry'} for ${eventRecord.reference}: ${error.message}`);
    }
  }
}

router.post('/webhooks/paystack', async (req, res) => {
  if (!paystack.verifyWebhookSignature(
    req.rawBody,
    req.get('paystack-signature'),
    req.get('x-paystack-signature')
  )) return res.status(401).json({ message: 'Invalid webhook signature.' });

  const event = req.body || {};
  if (!event.event || !event.data || typeof event.data !== 'object') {
    return res.status(400).json({ message: 'Invalid webhook payload.' });
  }
  if (event.event !== 'charge.success' && event.event !== 'charge.failed') {
    return res.status(200).json({ received: true, ignored: true });
  }
  const reference = String(event.data.reference || '');
  if (!reference) return res.status(400).json({ message: 'Missing transaction reference.' });

  // Persist before acknowledging. A unique raw-body hash makes provider retries
  // idempotent; the worker can resume pending events after a process restart.
  const eventHash = crypto.createHash('sha256').update(req.rawBody).digest('hex');
  try {
    await PaystackWebhookEvent.updateOne(
      { eventHash },
      {
        $setOnInsert: {
          eventHash,
          event: String(event.event).slice(0, 80),
          reference: reference.slice(0, 120),
          payload: event,
          status: 'pending',
          attempts: 0,
          nextAttemptAt: new Date()
        }
      },
      { upsert: true }
    );
    res.status(200).json({ received: true });
    // Best-effort immediate processing; the durable worker also retries later.
    void processPendingPaystackWebhooks().catch(error => {
      console.error('[paystack] webhook worker failed:', error.message);
    });
  } catch (error) {
    console.error('[paystack] webhook persistence failed:', error.message);
    return res.status(500).json({ message: 'Webhook could not be safely recorded. Paystack should retry.' });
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


// Retry an M-Pesa charge on an existing order. A new charge is only created
// after Paystack confirms the previous reference did not succeed.
router.post('/payment-retry/:orderNumber', createOrderLimiter, async (req, res, next) => {
  let claimedOrder = null;
  let reserved = [];
  let chargeRequestStarted = false;
  try {
    if (!paystack.isConfigured()) return res.status(503).json({ message: 'Online M-Pesa payments are temporarily unavailable.' });
    const orderNumber = normalizeOrderNumber(req.params.orderNumber);
    const phone = normalizePhone(req.body?.phone);
    if (!orderNumber || !phone) return res.status(400).json({ message: 'Valid order number and checkout phone are required.' });

    let order = await Order.findOne({ orderNumber, 'payment.method': 'paystack' });
    if (!order || normalizePhone(order.customer?.phone) !== phone) {
      return res.status(404).json({ message: 'We could not find this order. Check the order number and phone number.' });
    }
    if (order.payment.status === 'paid') return res.json({ paymentStatus: 'paid', orderNumber });
    if (['cancelled', 'delivered'].includes(order.status)) {
      return res.status(409).json({ message: 'This order can no longer accept a payment retry. Contact the shop for assistance.' });
    }
    if (order.payment.status === 'pending' && order.payment.reference) {
      try {
        const transaction = await paystack.verifyTransaction(order.payment.reference);
        await applyVerifiedPaystackTransaction(order, transaction);
      } catch (error) {
        console.warn('[paystack] retry reconciliation failed:', error.message);
      }
      order = await Order.findById(order._id);
      if (order.payment.status === 'paid') return res.json({ paymentStatus: 'paid', orderNumber });
      if (order.payment.status !== 'failed') {
        return res.status(409).json({ paymentStatus: 'pending', message: 'The previous payment is still being processed. Check your phone or try checking again shortly; a second charge has not been started.' });
      }
    }
    if (order.payment.status !== 'failed') {
      return res.status(409).json({ paymentStatus: order.payment.status, message: 'This order is not currently eligible for a payment retry.' });
    }

    // Atomically claim the failed order so simultaneous taps cannot create
    // multiple STK requests or reserve inventory more than once.
    const newReference = `mmlh-${order.orderNumber.toLowerCase()}-${crypto.randomBytes(5).toString('hex')}`;
    claimedOrder = await Order.findOneAndUpdate(
      { _id: order._id, 'payment.method': 'paystack', 'payment.status': 'failed' },
      { $set: { 'payment.status': 'pending', 'payment.reference': newReference, 'payment.initiatedAt': new Date(), 'payment.lastVerifiedAt': null, 'payment.failureReason': '' } },
      { new: true }
    );
    if (!claimedOrder) return res.status(409).json({ message: 'A payment retry is already in progress. Refresh the payment status.' });

    reserved = await reserveInventory((claimedOrder.items || []).map(item => ({ productId: item.productId, qty: Number(item.qty) || 0 })), claimedOrder.shopId || null);
    if (reserved === false) {
      await Order.updateOne({ _id: claimedOrder._id, 'payment.reference': newReference, 'payment.status': 'pending' }, { $set: { 'payment.status': 'failed', 'payment.failureReason': 'Stock is no longer available.' } });
      return res.status(409).json({ message: 'Some items are no longer available. Contact us to arrange your order.' });
    }

    try {
      chargeRequestStarted = true;
      const charge = await paystack.initiateMpesaCharge({
        amountKes: claimedOrder.total,
        phone: claimedOrder.payment.phone || claimedOrder.customer.phone,
        email: claimedOrder.customer.email,
        orderNumber: claimedOrder.orderNumber,
        reference: newReference
      });
      if (charge.reference !== newReference) throw new Error('Paystack returned a different transaction reference.');
      if (['failed', 'timeout'].includes(charge.status.toLowerCase())) {
        await Order.updateOne({ _id: claimedOrder._id, 'payment.reference': newReference, 'payment.status': 'pending' }, { $set: { 'payment.status': 'failed', 'payment.failureReason': charge.displayText.slice(0, 300) } });
        await releaseInventory(reserved, claimedOrder.shopId || null);
        return res.status(502).json({ paymentStatus: 'failed', message: 'Paystack could not start the payment. You can try again.' });
      }
      if (charge.status.toLowerCase() === 'success') {
        const transaction = await paystack.verifyTransaction(newReference);
        await applyVerifiedPaystackTransaction(claimedOrder, transaction);
        const refreshed = await Order.findById(claimedOrder._id).select('payment.status').lean();
        if (refreshed?.payment?.status === 'paid') return res.json({ paymentStatus: 'paid', orderNumber });
      }
      return res.status(202).json({ paymentStatus: 'pending', orderNumber, paymentInstruction: charge.displayText });
    } catch (error) {
      if (error.providerRejected) {
        await Order.updateOne({ _id: claimedOrder._id, 'payment.reference': newReference, 'payment.status': 'pending' }, { $set: { 'payment.status': 'failed', 'payment.failureReason': error.message.slice(0, 300) } });
        await releaseInventory(reserved, claimedOrder.shopId || null);
        return res.status(502).json({ paymentStatus: 'failed', message: 'The payment request could not be started. Please try again.' });
      }
      // An uncertain network result must stay pending to prevent duplicate charges.
      console.warn('[paystack] retry charge outcome uncertain:', error.message);
      return res.status(202).json({ paymentStatus: 'pending', orderNumber, message: 'We could not confirm whether a new prompt was sent. Check your phone before retrying again.' });
    }
  } catch (error) {
    if (claimedOrder && !chargeRequestStarted) {
      await Order.updateOne(
        { _id: claimedOrder._id, 'payment.status': 'pending' },
        { $set: { 'payment.status': 'failed', 'payment.failureReason': 'Could not prepare the payment retry.' } }
      ).catch(() => {});
      if (Array.isArray(reserved) && reserved.length) await releaseInventory(reserved, claimedOrder.shopId || null).catch(() => {});
    }
    // Once the provider request has started, preserve pending state on uncertain
    // failures to avoid issuing a second charge while the first may be in flight.
    next(error);
  }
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
    if (result.draft.payment.method === 'paystack') {
      const paymentPhone = normalisePhone(req.body?.paymentPhone || result.draft.customer.phone);
      if (!paymentPhone) return res.status(400).json({ error: 'invalid_order', errors: { paymentPhone: 'Enter a valid Kenyan M-Pesa number.' } });
      result.draft.payment.phone = paymentPhone;
    }
    if (result.draft.payment.method === 'paystack' && !paystack.isConfigured()) {
      return res.status(503).json({ message: 'Online M-Pesa payments are temporarily unavailable. Please try again later.' });
    }

    const customer = await findOrCreateCustomer(result.draft.customer);
    reserved = await reserveInventory(result.draft.items);
    if (reserved === false) return res.status(409).json({ error: 'out_of_stock', message: 'One or more items just sold out. Please review your bag.' });

    const trackingToken = createTrackingToken();
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const orderNumber = newOrderNumber();
        const draft = { ...result.draft, customerId: customer._id, orderNumber, trackingTokenHash: hashTrackingToken(trackingToken) };
        if (draft.payment.status === 'pending') draft.payment.initiatedAt = new Date();
        createdOrder = await Order.create(draft);
        break;
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }
    if (!createdOrder) throw new Error('Could not allocate an order number');

    await invalidateStorefrontCatalogue();
    await recordCustomerOrder(customer._id, createdOrder.total).catch(error => console.error('[customer] order statistics update failed:', error.message));
    const notificationOrder = createdOrder.toObject();
    delete notificationOrder.trackingTokenHash;
    delete notificationOrder.emailTrackingTokenHash;
    if (notificationOrder.payment) delete notificationOrder.payment.phone;
    if (createdOrder.payment.method !== 'paystack') {
      // Pay-on-delivery and other non-Paystack order notification behaviour is unchanged.
      sendOrderNotifications(notificationOrder, { trackingToken }).catch(error => console.error('[order-email] notification processing failed:', error.message));
      sendOrderPushNotifications(notificationOrder).catch(error => console.error('[order-push] notification processing failed:', error.message));
    }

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
          phone: createdOrder.payment.phone || createdOrder.customer.phone,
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
          paymentInstruction = 'The M-Pesa request could not be started. No payment was taken. Use Retry M-Pesa below to try again.';
        } else {
        // A network timeout can happen after the provider has accepted a charge.
        // Keep the order pending and stock reserved; never risk a duplicate charge.
        console.error('[paystack] charge outcome uncertain:', error.message);
        paymentInstruction = 'We could not confirm whether the M-Pesa prompt was sent. Check your phone before trying again. Keep your order number and contact support if no prompt arrives.';
        }
      }
    }

    const plain = createdOrder.toObject();
    if (plain.payment) { delete plain.payment.reference; delete plain.payment.phone; }
    delete plain.trackingTokenHash;
    delete plain.emailTrackingTokenHash;
    // Return the one-time bearer token to the customer who just created this order.
    // It is never stored in plaintext; only its SHA-256 digest is persisted.
    plain.trackingToken = trackingToken;
    return res.status(201).json({ order: plain, ...(paymentInstruction ? { paymentInstruction } : {}) });
  } catch (error) {
    if (!createdOrder && Array.isArray(reserved) && reserved.length) await releaseInventory(reserved).catch(() => {});
    next(error);
  }
});

router.processPendingPaystackWebhooks = processPendingPaystackWebhooks;
module.exports = router;
