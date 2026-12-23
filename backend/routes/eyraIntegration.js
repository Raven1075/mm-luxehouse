const express = require('express');
const crypto = require('crypto');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const AdminAuditLog = require('../models/AdminAuditLog');
const { STATUSES, canTransition } = require('../services/orderWorkflow');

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
  const bodyHash = req.method === 'GET' || req.method === 'HEAD'
    ? ''
    : crypto.createHash('sha256').update(req.rawBody || Buffer.alloc(0)).digest('hex');
  const canonical = [timestamp, req.method.toUpperCase(), path, bodyHash].filter((value, index) => index < 3 || value).join('\n');
  const expected = crypto.createHmac('sha256', secret).update(canonical).digest();
  let supplied;
  try { supplied = Buffer.from(signature, 'hex'); } catch (_) { return res.status(401).json({ error: 'invalid_integration_signature' }); }
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'invalid_integration_signature' });
  }
  next();
}

router.use(verifyEyraRequest);


router.get('/management/catalogue', async (req, res, next) => {
  try {
    const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 50));
    const search = String(req.query.search || '').trim().slice(0, 100);
    const filter = { shopId: null, archived: { $ne: true } };
    if (search) {
      const escaped = search.split('').map(char => '.*+?^$' .includes(char) || '()[]{}|\\'.includes(char) ? '\\' + char : char).join('');
      filter.$or = [
        { name: new RegExp(escaped, 'i') },
        { sku: new RegExp(escaped, 'i') },
        { brand: new RegExp(escaped, 'i') }
      ];
    }
    const [products, total, categories, brands] = await Promise.all([
      Product.find(filter)
        .select('legacyId sku name slug categoryId brandId brand price salePrice available archived image images colors variants variationsEnabled stockQuantity createdAt updatedAt')
        .populate('categoryId', 'name slug')
        .populate('brandId', 'name slug')
        .sort({ updatedAt: -1, name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
      Category.find({ shopId: null }).select('name slug active parentId sortOrder').sort({ sortOrder: 1, name: 1 }).lean(),
      Brand.find({ shopId: null }).select('name slug category active featured sortOrder').sort({ sortOrder: 1, name: 1 }).lean()
    ]);
    res.set('Cache-Control', 'private, no-store');
    res.json({
      products: products.map(product => ({
        id: String(product._id),
        legacyId: product.legacyId,
        sku: product.sku || '',
        name: product.name,
        slug: product.slug,
        category: product.categoryId?.name || '',
        categoryId: product.categoryId?._id ? String(product.categoryId._id) : '',
        brand: product.brandId?.name || product.brand || '',
        brandId: product.brandId?._id ? String(product.brandId._id) : '',
        price: Number(product.price) || 0,
        salePrice: product.salePrice == null ? null : Number(product.salePrice),
        available: product.available !== false,
        image: product.image || '',
        images: product.images || [],
        colors: product.colors || [],
        variants: (product.variants || []).map(v => ({ id: String(v._id), name: v.name, price: v.price ?? null, salePrice: v.salePrice ?? null })),
        variationsEnabled: !!product.variationsEnabled,
        stockQuantity: product.stockQuantity ?? null,
        updatedAt: product.updatedAt
      })),
      categories: categories.map(c => ({ id: String(c._id), name: c.name, slug: c.slug, active: c.active !== false, parentId: c.parentId ? String(c.parentId) : null })),
      brands: brands.map(b => ({ id: String(b._id), name: b.name, slug: b.slug, category: b.category, active: b.active !== false, featured: !!b.featured })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) { next(error); }
});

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


router.patch('/orders/:id/status', async (req, res, next) => {
  try {
    const body = req.body || {};
    const allowedKeys = ['status', 'expectedStatus', 'workspaceId'];
    if (Object.keys(body).some(key => !allowedKeys.includes(key))) {
      return res.status(400).json({ error: 'invalid_update_fields' });
    }
    const { status, expectedStatus, workspaceId } = body;
    if (!workspaceId || typeof workspaceId !== 'string' || !/^[a-f0-9]{24}$/i.test(workspaceId)) {
      return res.status(400).json({ error: 'invalid_workspace' });
    }
    if (!STATUSES.includes(status) || status === 'cancelled' || !STATUSES.includes(expectedStatus)) {
      return res.status(400).json({ error: 'invalid_order_status' });
    }
    const order = await Order.findOne({ _id: req.params.id, shopId: null });
    if (!order) return res.status(404).json({ error: 'order_not_found' });
    if (order.status !== expectedStatus) {
      return res.status(409).json({ error: 'order_status_changed', currentStatus: order.status });
    }
    if (!canTransition(order.status, status) || status === order.status) {
      return res.status(409).json({ error: 'status_transition_not_allowed' });
    }
    if (['processing', 'dispatched', 'delivered'].includes(status) &&
        order.payment?.method === 'paystack' && order.payment.status !== 'paid') {
      return res.status(409).json({ error: 'payment_confirmation_required' });
    }
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, shopId: null, status: expectedStatus },
      {
        $set: { status },
        $push: { statusHistory: { from: expectedStatus, to: status, changedByName: 'EYRA Business Workspace' } }
      },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ error: 'order_status_changed' });
    await AdminAuditLog.create({
      shopId: null,
      actorUserId: null,
      action: 'order.updated_via_eyra',
      entityType: 'Order',
      entityId: String(updated._id),
      metadata: { from: expectedStatus, to: status, workspaceId, source: 'EYRA' },
      ip: 'EYRA server integration'
    });
    res.set('Cache-Control', 'private, no-store');
    res.json({
      order: {
        id: String(updated._id),
        orderNumber: updated.orderNumber,
        status: updated.status,
        paymentStatus: updated.payment?.status || 'pending',
        updatedAt: updated.updatedAt
      }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
