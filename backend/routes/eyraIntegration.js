const express = require('express');
const crypto = require('crypto');
const Order = require('../models/Order');

const router = express.Router();

function verifyEyraRequest(req, res, next) {
  const secret = process.env.EYRA_INTEGRATION_SECRET;
  if (!secret || secret.length < 32) {
    return res.status(503).json({ error: 'integration_not_configured' });
  }

  const timestamp = String(req.get('x-eyra-timestamp') || '');
  const signature = String(req.get('x-eyra-signature') || '');
  if (!/^\d{10,13}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(signature)) {
    return res.status(401).json({ error: 'invalid_integration_signature' });
  }

  const timestampMs = timestamp.length === 13 ? Number(timestamp) : Number(timestamp) * 1000;
  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000) {
    return res.status(401).json({ error: 'expired_integration_signature' });
  }

  const path = req.originalUrl.split('?')[0];
  const canonical = [timestamp, req.method.toUpperCase(), path].join('\n');
  const expected = crypto.createHmac('sha256', secret).update(canonical).digest();
  let supplied;
  try { supplied = Buffer.from(signature, 'hex'); } catch (_) { return res.status(401).json({ error: 'invalid_integration_signature' }); }
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'invalid_integration_signature' });
  }
  next();
}

router.use(verifyEyraRequest);

router.get('/orders', async (req, res, next) => {
  try {
    const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 50));
    const filter = { shopId: null };
    const [orders, total] = await Promise.all([
      Order.find(filter)
        .select('orderNumber customer items subtotal delivery total payment status createdAt updatedAt')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Order.countDocuments(filter)
    ]);

    res.set('Cache-Control', 'private, no-store');
    res.json({
      orders: orders.map(order => ({
        id: String(order._id),
        orderNumber: order.orderNumber,
        customer: {
          name: order.customer?.name || '',
          phone: order.customer?.phone || '',
          email: order.customer?.email || ''
        },
        items: (order.items || []).map(item => ({
          productId: item.productId,
          name: item.name,
          category: item.category || '',
          color: item.color || '',
          variant: item.variant || '',
          unitPrice: Number(item.unitPrice) || 0,
          quantity: Number(item.qty) || 0,
          lineTotal: Number(item.lineTotal) || 0
        })),
        subtotal: Number(order.subtotal) || 0,
        delivery: {
          method: order.delivery?.method || '',
          locationName: order.delivery?.locationName || '',
          fee: Number(order.delivery?.fee) || 0,
          trackingReference: order.delivery?.trackingReference || '',
          trackingUrl: order.delivery?.trackingUrl || ''
        },
        total: Number(order.total) || 0,
        currency: order.payment?.currency || 'KES',
        paymentMethod: order.payment?.method || '',
        paymentStatus: order.payment?.status || 'pending',
        status: order.status || 'new',
        createdAt: order.createdAt,
        updatedAt: order.updatedAt
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    next(error);
  }
});


router.get('/overview', async (req, res, next) => {
  try {
    const orders = await Order.find({ shopId: null })
      .select('status createdAt total payment.status')
      .lean();
    const byStatus = { new: 0, confirmed: 0, processing: 0, dispatched: 0, delivered: 0, cancelled: 0 };
    for (const order of orders) {
      if (Object.prototype.hasOwnProperty.call(byStatus, order.status)) byStatus[order.status] += 1;
    }
    const activeOrders = orders.filter(order => order.status !== 'cancelled');
    const today = new Date();
    const startOfToday = new Date(today);
    startOfToday.setHours(0, 0, 0, 0);
    const todayOrders = activeOrders.filter(order => new Date(order.createdAt) >= startOfToday);
    const paidOrders = activeOrders.filter(order => order.payment?.status === 'paid');
    res.set('Cache-Control', 'private, no-store');
    res.json({
      store: 'M&M Luxe House',
      generatedAt: new Date().toISOString(),
      totals: {
        orders: orders.length,
        activeOrders: activeOrders.length,
        sales: activeOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
        paidSales: paidOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
        unpaidOrders: activeOrders.filter(order => order.payment?.status !== 'paid').length
      },
      today: {
        orders: todayOrders.length,
        sales: todayOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0)
      },
      byStatus
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
