const express = require('express');
const Order = require('../models/Order');
const { requirePermission, dataScope } = require('../middleware/adminAuth');
const { STATUSES, PAYMENT_STATUSES, canTransition, cleanNote } = require('../services/orderWorkflow');
const { audit } = require('../services/audit');
const InventoryAdjustment = require('../models/InventoryAdjustment');
const Product = require('../models/Product');

const router = express.Router();

function scope(req) {
  return dataScope(req);
}

function shopDataScope(req) {
  if (req.adminUser.role === 'super_admin' && !req.shopId) return {};
  const selectedShop = req.shopId ? { shopId: req.shopId } : null;
  return selectedShop ? { $or: [selectedShop, { shopId: null }] } : { shopId: null };
}

function numberInRange(value, defaultValue, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : defaultValue;
}

function escapedPattern(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

router.get('/', requirePermission('orders:read'), async (req, res, next) => {
  try {
    const page = numberInRange(req.query.page, 1, 1, 1000000);
    const limit = numberInRange(req.query.limit, 25, 1, 100);
    const filter = shopDataScope(req);
    if (STATUSES.includes(req.query.status)) filter.status = req.query.status;
    if (PAYMENT_STATUSES.includes(req.query.paymentStatus)) filter['payment.status'] = req.query.paymentStatus;
    if (req.query.from || req.query.to) {
      filter.createdAt = {};
      if (req.query.from) filter.createdAt.$gte = new Date(req.query.from);
      if (req.query.to) { const end = new Date(req.query.to); end.setHours(23, 59, 59, 999); filter.createdAt.$lte = end; }
    }
    const query = typeof req.query.query === 'string' ? req.query.query.trim().slice(0, 80) : '';
    if (query) {
      const pattern = new RegExp(escapedPattern(query), 'i');
      filter.$and = [{ $or: [{ orderNumber: pattern }, { 'customer.name': pattern }, { 'customer.phone': pattern }, { 'customer.email': pattern }] }];
    }
    const [orders, total] = await Promise.all([Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Order.countDocuments(filter)]);
    res.json({ orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

// This router is mounted at /api/admin/orders before the general admin router.
// Keep the static summary route ahead of /:id so "summary" is never cast as an ObjectId.
router.get('/summary', requirePermission('orders:read'), async (req, res, next) => {
  try {
    const orders = await Order.find(shopDataScope(req)).select('status createdAt total payment.status').lean();
    const byStatus = { new: 0, confirmed: 0, processing: 0, dispatched: 0, delivered: 0, cancelled: 0 };
    for (const order of orders) if (byStatus[order.status] !== undefined) byStatus[order.status] += 1;
    const activeOrders = orders.filter(order => order.status !== 'cancelled');
    const today = new Date();
    const startOfToday = new Date(today); startOfToday.setHours(0, 0, 0, 0);
    const todayOrders = activeOrders.filter(order => new Date(order.createdAt) >= startOfToday);
    res.json({
      byStatus,
      today: {
        orders: todayOrders.length,
        sales: todayOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0)
      },
      unpaid: activeOrders.filter(order => order.payment && order.payment.status !== 'paid').length,
      total: orders.length,
      sales: activeOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0)
    });
  } catch (error) { next(error); }
});

router.get('/:id', requirePermission('orders:read'), async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, ...shopDataScope(req) }).lean();
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    res.json({ order });
  } catch (error) { next(error); }
});

router.patch('/:id', requirePermission('orders:manage'), async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, ...shopDataScope(req) });
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    const body = req.body || {};
    const changed = {};
    if (body.expectedStatus !== undefined && body.expectedStatus !== order.status) return res.status(409).json({ message: 'This order changed. Refresh and try again.' });
    // Cancellation is an atomic close operation. It is deliberately allowed while
    // a Paystack STK request is pending; the payment webhook cannot reopen it.
    if (body.status === 'cancelled') {
      if (!canTransition(order.status, 'cancelled')) return res.status(400).json({ message: 'That order status transition is not allowed.' });
      const set = { status: 'cancelled' };
      if (order.payment?.status !== 'paid') {
        set['payment.status'] = 'cancelled';
        set['payment.failureReason'] = 'Order cancelled by an administrator.';
      }
      const closed = await Order.findOneAndUpdate({
        _id: order._id, ...shopDataScope(req), status: order.status, 'payment.status': order.payment?.status
      }, {
        $set: set,
        $push: { statusHistory: { from: order.status, to: 'cancelled', changedBy: req.adminUser._id, changedByName: req.adminUser.name } }
      }, { new: true });
      if (!closed) return res.status(409).json({ message: 'This order or payment changed while you were cancelling it. Refresh and review the latest status.' });
      let restocked = [];
      let warning;
      try {
        for (const [legacyId, quantity] of (closed.items || []).reduce((map, item) => map.set(item.productId, (map.get(item.productId) || 0) + (Number(item.qty) || 0)), new Map())) {
          const product = await Product.findOne({ ...shopDataScope(req), legacyId });
          if (!product || product.stockQuantity === null) continue;
          const previousQuantity = product.stockQuantity;
          product.stockQuantity += quantity;
          await product.save();
          await InventoryAdjustment.create({ shopId: product.shopId, productId: product._id, previousQuantity, adjustment: quantity, nextQuantity: product.stockQuantity, reason: `Order ${closed.orderNumber} cancelled`, actorUserId: req.adminUser._id });
          restocked.push(product._id);
        }
      } catch (error) { warning = 'The order was cancelled, but inventory could not be fully restored. Review stock history.'; }
      const changed = { status: { from: order.status, to: 'cancelled' }, paymentStatus: order.payment?.status !== 'paid' ? { from: order.payment?.status, to: 'cancelled' } : undefined };
      await audit(req, 'order.cancelled', 'Order', closed._id, changed);
      return res.json({ order: closed.toObject(), restocked, warning });
    }
    if (body.status !== undefined) {
      if (order.payment?.method === 'paystack' && order.payment.status !== 'paid' && ['processing', 'dispatched', 'delivered'].includes(body.status)) {
        return res.status(409).json({ message: 'This order cannot be fulfilled until Paystack confirms the M-Pesa payment.' });
      }
      if (!STATUSES.includes(body.status) || !canTransition(order.status, body.status)) return res.status(400).json({ message: 'That order status transition is not allowed.' });
      if (body.status !== order.status) {
        changed.status = { from: order.status, to: body.status };
        order.statusHistory.push({ from: order.status, to: body.status, changedBy: req.adminUser._id, changedByName: req.adminUser.name });
        order.status = body.status;
      }
    }
    if (body.paymentStatus !== undefined) {
      if (!PAYMENT_STATUSES.includes(body.paymentStatus)) return res.status(400).json({ message: 'That payment status is not valid.' });
      if (order.payment?.method === 'paystack' && body.paymentStatus !== order.payment.status) {
        return res.status(409).json({ message: 'Paystack payment statuses are controlled by verified provider notifications and cannot be edited manually.' });
      }
      if (order.status === 'cancelled' && body.paymentStatus === 'paid') return res.status(409).json({ message: 'A cancelled order cannot be marked as paid.' });
      if (body.paymentStatus === 'paid' && order.payment.method === 'paystack' && order.payment.status !== 'paid') {
        return res.status(409).json({ message: 'Paystack payments can only be marked paid after a verified provider confirmation.' });
      }
      if (body.paymentStatus === 'paid' && order.payment.status !== 'paid' && order.payment.method === 'mpesa') {
        const reference = typeof body.paymentReference === 'string' ? body.paymentReference.trim() : '';
        if (reference && !/^[a-z0-9]{6,20}$/i.test(reference)) return res.status(400).json({ message: 'Enter a valid 6 to 20 character payment reference.' });
        order.payment.reference = reference || undefined;
        order.payment.paidAt = new Date();
        order.payment.confirmedByName = req.adminUser.name;
      }
      if (body.paymentStatus !== order.payment.status) { changed.paymentStatus = { from: order.payment.status, to: body.paymentStatus }; order.payment.status = body.paymentStatus; }
    }
    if (changed.paymentStatus?.to === 'paid' && order.delivery?.method === 'parcel' && order.status === 'new') {
      changed.status = { from: order.status, to: 'confirmed' };
      order.statusHistory.push({ from: order.status, to: 'confirmed', changedBy: req.adminUser._id, changedByName: req.adminUser.name });
      order.status = 'confirmed';
    }
    if (!Object.keys(changed).length) return res.status(400).json({ message: 'Provide a permitted order or payment status change.' });
    let restocked = [];
    let warning;
    if (changed.status?.to === 'cancelled') {
      try {
        for (const [legacyId, quantity] of (order.items || []).reduce((map, item) => map.set(item.productId, (map.get(item.productId) || 0) + (Number(item.qty) || 0)), new Map())) {
          const product = await Product.findOne({ ...shopDataScope(req), legacyId });
          if (!product || product.stockQuantity === null) continue;
          product.stockQuantity += quantity;
          await product.save();
          await InventoryAdjustment.create({ shopId: product.shopId, productId: product._id, previousQuantity: product.stockQuantity - quantity, adjustment: quantity, nextQuantity: product.stockQuantity, reason: `Order ${order.orderNumber} cancelled`, actorUserId: req.adminUser._id });
          restocked.push(product._id);
        }
      } catch (error) { warning = 'The order was cancelled, but inventory could not be fully restored. Review stock history.'; }
    }
    await order.save();
    await audit(req, 'order.updated', 'Order', order._id, changed);
    res.json({ order: order.toObject(), restocked, warning });
  } catch (error) { next(error); }
});

router.patch('/:id/tracking', requirePermission('orders:manage'), async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, ...shopDataScope(req) });
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    const body = req.body || {};
    const clean = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
    const courierName = clean(body.courierName, 100);
    const trackingReference = clean(body.trackingReference, 100);
    const customerUpdate = clean(body.customerUpdate, 300);
    const trackingUrl = clean(body.trackingUrl, 500);
    if (trackingUrl) {
      let parsed;
      try { parsed = new URL(trackingUrl); } catch (_) { return res.status(400).json({ message: 'Enter a valid tracking URL.' }); }
      if (!['https:', 'http:'].includes(parsed.protocol)) return res.status(400).json({ message: 'Tracking links must use HTTP or HTTPS.' });
    }
    order.delivery = order.delivery || {};
    order.delivery.courierName = courierName;
    order.delivery.trackingReference = trackingReference;
    order.delivery.trackingUrl = trackingUrl;
    order.delivery.customerUpdate = customerUpdate;
    await order.save();
    await audit(req, 'order.tracking_updated', 'Order', order._id, { courierName: !!courierName, trackingReference: !!trackingReference, trackingUrl: !!trackingUrl, customerUpdate: !!customerUpdate });
    res.json({ order: order.toObject() });
  } catch (error) { next(error); }
});

router.post('/:id/notes', requirePermission('orders:manage'), async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, ...shopDataScope(req) });
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    const body = cleanNote(req.body && req.body.body);
    if (!body) return res.status(400).json({ message: 'Enter a note of up to 500 characters.' });
    order.notes.push({ body, authorId: req.adminUser._id, authorName: req.adminUser.name });
    await order.save();
    await audit(req, 'order_note.created', 'Order', order._id);
    res.status(201).json({ note: order.notes[order.notes.length - 1].toObject() });
  } catch (error) { next(error); }
});

module.exports = router;
