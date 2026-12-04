const express = require('express');
const DeliveryLocation = require('../models/DeliveryLocation');
const Setting = require('../models/Setting');
const Shop = require('../models/Shop');
const AdminAuditLog = require('../models/AdminAuditLog');
const Order = require('../models/Order');
const Customer = require('../models/Customer');
const Product = require('../models/Product');
const InventoryAdjustment = require('../models/InventoryAdjustment');
const PushSubscription = require('../models/PushSubscription');
const { vapidConfig, sendWebPush } = require('../services/webPush');
const { loadSettings } = require('../services/settings');
const { slugify, records: approvedLocations } = require('../data/deliveryLocations');
const { requirePermission, requireRole, dataScope } = require('../middleware/adminAuth');
const { audit } = require('../services/audit');

const router = express.Router();

// Browser push subscriptions are tied to the signed-in administrator, not customer accounts.
router.get('/push/public-key', requireRole('super_admin', 'shop_admin'), (req, res) => {
  try { res.json({ publicKey: vapidConfig().publicKey }); }
  catch (_) { res.status(503).json({ message: 'Push notifications are not configured on the server yet.' }); }
});

router.get('/push/status', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const count = await PushSubscription.countDocuments({ adminUserId: req.adminUser._id });
    res.json({ enabled: count > 0, devices: count });
  } catch (error) { next(error); }
});

router.post('/push/subscribe', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const subscription = req.body && req.body.subscription;
    const endpoint = subscription && typeof subscription.endpoint === 'string' ? subscription.endpoint : '';
    const keys = subscription && subscription.keys;
    if (!/^https:\/\//i.test(endpoint) || endpoint.length > 2048 || !keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') {
      return res.status(400).json({ message: 'The browser returned an invalid push subscription.' });
    }
    await PushSubscription.findOneAndUpdate({ endpoint }, {
      $set: { adminUserId: req.adminUser._id, shopId: req.shopId || null, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, userAgent: String(req.get('user-agent') || '').slice(0, 500), lastUsedAt: new Date() }
    }, { upsert: true, new: true, setDefaultsOnInsert: true });
    res.status(201).json({ enabled: true });
  } catch (error) { next(error); }
});

router.delete('/push/subscription', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const endpoint = req.body && req.body.endpoint;
    if (typeof endpoint !== 'string' || endpoint.length > 2048) return res.status(400).json({ message: 'A valid subscription endpoint is required.' });
    await PushSubscription.deleteOne({ endpoint, adminUserId: req.adminUser._id });
    res.json({ enabled: false });
  } catch (error) { next(error); }
});

router.post('/push/test', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const subscriptions = await PushSubscription.find({ adminUserId: req.adminUser._id }).lean();
    if (!subscriptions.length) return res.status(409).json({ message: 'Enable push notifications on this device first.' });
    const payload = {
      title: 'M&M Luxe House · Test notification',
      body: 'Push notifications are connected on this device. New order alerts are ready.',
      tag: 'mm-luxe-push-test',
      url: '/#/settings'
    };
    const results = await Promise.all(subscriptions.map(async subscription => {
      try {
        const result = await sendWebPush(subscription, payload);
        if (result.expired) {
          await PushSubscription.deleteOne({ _id: subscription._id });
          return 'expired';
        }
        await PushSubscription.updateOne({ _id: subscription._id }, { $set: { lastUsedAt: new Date() } });
        return 'sent';
      } catch (error) {
        console.error(`[admin push-test] delivery failed for subscription ${subscription._id}:`, error.message);
        return 'failed';
      }
    }));
    const sent = results.filter(result => result === 'sent').length;
    const failed = results.filter(result => result === 'failed').length;
    const expired = results.filter(result => result === 'expired').length;
    res.status(sent ? 200 : 502).json({ sent, failed, expired, message: sent ? 'Test notification sent.' : 'The test notification could not be delivered. Check the backend logs and VAPID configuration.' });
  } catch (error) { next(error); }
});

function scope(req) {
  return dataScope(req);
}

function logRouteError(route, error) {
  console.error(`[admin ${route}]`, error && error.stack ? error.stack : error);
}

function settingsScope(req) {
  return req.shopId ? { shopId: req.shopId } : {};
}

// Delivery locations are global checkout configuration in the storefront; legacy
// rows may have shopId:null even after a shop is selected in the admin.
function locationScope(req) {
  return req.adminUser.role === 'super_admin' && !req.shopId ? {} : {
    $or: [{ shopId: req.shopId || null }, { shopId: null }]
  };
}

function shopDataScope(req) {
  const selectedShop = req.shopId ? { shopId: req.shopId } : null;
  const legacyGlobal = { shopId: null };
  if (req.adminUser.role === 'super_admin' && !req.shopId) return {};
  return selectedShop ? { $or: [selectedShop, legacyGlobal] } : legacyGlobal;
}

const EDITABLE = ['name', 'aliases', 'region', 'zone', 'deliveryType', 'fee', 'paymentOnDelivery', 'latitude', 'longitude', 'coordinatesVerified', 'radiusKm', 'active'];

function pickLocation(body) {
  const data = {};
  EDITABLE.forEach(key => { if (body && body[key] !== undefined) data[key] = body[key]; });
  if (typeof data.aliases === 'string') data.aliases = data.aliases.split(',').map(item => item.trim()).filter(Boolean);
  ['fee', 'latitude', 'longitude', 'radiusKm'].forEach(key => { if (data[key] === '') data[key] = null; });
  if (data.coordinatesVerified && (data.latitude === null || data.longitude === null)) {
    throw Object.assign(new Error('Verified coordinates need both latitude and longitude.'), { status: 400 });
  }
  return data;
}

function shopPayload(shop) {
  return {
    id: String(shop._id),
    name: shop.name,
    slug: shop.slug,
    active: !!shop.active,
    domains: Array.isArray(shop.domains) ? shop.domains : [],
    isDefault: !!shop.isDefault,
    createdAt: shop.createdAt,
    updatedAt: shop.updatedAt
  };
}

function cleanDomains(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(item => String(item).trim().toLowerCase()).filter(Boolean))];
}

function locationState(location) {
  const baseline = approvedLocations.find(record => record.slug === location.slug);
  const approved = baseline ? {
    zone: baseline.zone,
    deliveryType: baseline.deliveryType,
    fee: baseline.fee,
    paymentOnDelivery: baseline.paymentOnDelivery
  } : null;
  const modified = !!(approved && ['zone', 'deliveryType', 'fee', 'paymentOnDelivery'].some(key => (location[key] ?? null) !== (approved[key] ?? null)));
  return { ...location, approved, modified, custom: !approved };
}

function percentDelta(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return 0;
  if (previous === 0) return current === 0 ? 0 : 100;
  return ((current - previous) / previous) * 100;
}

router.get('/shops', async (req, res, next) => {
  try {
    const filter = req.adminUser.role === 'super_admin' && !req.shopId ? {} : { _id: req.shopId };
    const shops = await Shop.find(filter).sort({ name: 1 }).lean();
    const activeShopId = shops.find(shop => shop.isDefault)?._id || shops.find(shop => shop.active)?._id || null;
    res.json({ shops: shops.map(shopPayload), activeShopId: activeShopId ? String(activeShopId) : null });
  } catch (error) { logRouteError('shops', error); next(error); }
});

router.post('/shops', requireRole('super_admin'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (!name || !/^([a-z0-9]+-?)+$/.test(slug)) {
      return res.status(400).json({ message: 'Provide a valid shop slug such as mm-luxe-house.' });
    }
    const exists = await Shop.exists({ slug });
    if (exists) return res.status(409).json({ message: 'A shop with that slug already exists.' });
    const domains = cleanDomains(body.domains);
    const shop = await Shop.create({ name, slug, domains, active: body.active !== false, isDefault: !(await Shop.exists({})) });
    await audit(req, 'shop.created', 'Shop', shop._id, { name: shop.name, slug: shop.slug });
    res.status(201).json({ shop: shopPayload(shop.toObject ? shop.toObject() : shop) });
  } catch (error) { next(error); }
});

router.patch('/shops/:id', requireRole('super_admin'), async (req, res, next) => {
  try {
    const shop = await Shop.findById(req.params.id);
    if (!shop) return res.status(404).json({ message: 'Shop not found.' });
    const body = req.body || {};
    if (body.name !== undefined) shop.name = String(body.name).trim() || shop.name;
    if (body.domains !== undefined) shop.domains = cleanDomains(body.domains);
    if (body.active !== undefined && shop.isDefault !== true) shop.active = !!body.active;
    await shop.save();
    await audit(req, 'shop.updated', 'Shop', shop._id, { name: shop.name, active: shop.active });
    res.json({ shop: shopPayload(shop.toObject ? shop.toObject() : shop) });
  } catch (error) { next(error); }
});

router.get('/audit', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const filter = req.adminUser.role === 'super_admin' && !req.shopId ? {} : { shopId: req.shopId };
    if (req.query.action) filter.action = req.query.action;
    const [entries, total] = await Promise.all([
      AdminAuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('actorUserId', 'name').lean(),
      AdminAuditLog.countDocuments(filter)
    ]);
    res.json({
      entries: entries.map(entry => ({
        ...entry,
        actorUserId: entry.actorUserId && typeof entry.actorUserId === 'object' ? { id: String(entry.actorUserId._id), name: entry.actorUserId.name } : null
      })),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit)
    });
  } catch (error) { next(error); }
});

router.get('/orders/summary', requirePermission('orders:read'), async (req, res, next) => {
  try {
    const filter = shopDataScope(req);
    const byStatus = { new: 0, confirmed: 0, processing: 0, dispatched: 0, delivered: 0, cancelled: 0 };
    const orders = await Order.find(filter).select('status createdAt total payment.status').lean();
    for (const order of orders) if (byStatus[order.status] !== undefined) byStatus[order.status] += 1;
    const today = new Date();
    const startOfToday = new Date(today); startOfToday.setHours(0, 0, 0, 0);
    const activeOrders = orders.filter(order => order.status !== 'cancelled');
    const todayOrders = activeOrders.filter(order => new Date(order.createdAt) >= startOfToday);
    const todaySales = todayOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const unpaid = activeOrders.filter(order => order.payment && order.payment.status !== 'paid').length;
    res.json({
      byStatus,
      today: { orders: todayOrders.length, sales: todaySales },
      unpaid,
      total: orders.length,
      sales: activeOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0)
    });
  } catch (error) { logRouteError('orders/summary', error); next(error); }
});

router.get('/customers/summary', requirePermission('customers:read'), async (req, res, next) => {
  try {
    const filter = shopDataScope(req);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const [totals] = await Customer.aggregate([
      { $match: filter },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        repeat: { $sum: { $cond: [{ $gt: [{ $ifNull: ['$orderCount', 0] }, 1] }, 1, 0] } },
        newThisMonth: { $sum: { $cond: [{ $gte: ['$lastOrderAt', monthStart] }, 1, 0] } },
        spend: { $sum: { $ifNull: ['$orderTotal', 0] } }
      } }
    ]);
    res.json({ total: totals?.total || 0, repeat: totals?.repeat || 0, newThisMonth: totals?.newThisMonth || 0, spend: totals?.spend || 0 });
  } catch (error) { logRouteError('customers/summary', error); next(error); }
});

router.get('/inventory/summary', requirePermission('inventory:read'), async (req, res, next) => {
  try {
    const filter = shopDataScope(req);
    const lowStockThreshold = 5;
    const [summary] = await Product.aggregate([
      { $match: filter },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        tracked: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$stockQuantity', null] }, null] }, 1, 0] } },
        low: { $sum: { $cond: [{ $and: [{ $ne: [{ $ifNull: ['$stockQuantity', null] }, null] }, { $lte: ['$stockQuantity', lowStockThreshold] }] }, 1, 0] } },
        out: { $sum: { $cond: [{ $eq: ['$stockQuantity', 0] }, 1, 0] } },
        value: { $sum: { $multiply: [{ $ifNull: ['$stockQuantity', 0] }, { $ifNull: ['$price', 0] }] } },
        units: { $sum: { $ifNull: ['$stockQuantity', 0] } }
      } }
    ]);
    const tracked = summary?.tracked || 0;
    res.json({ tracked, untracked: (summary?.total || 0) - tracked, low: summary?.low || 0, out: summary?.out || 0, value: summary?.value || 0, units: summary?.units || 0, lowStockThreshold });
  } catch (error) { logRouteError('inventory/summary', error); next(error); }
});

router.get('/inventory/adjustments', requirePermission('inventory:read'), async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const filter = dataScope(req);
    if (req.query.productId) filter.productId = req.query.productId;
    if (req.query.kind) filter.kind = req.query.kind;
    const [entries, total] = await Promise.all([
      InventoryAdjustment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('productId', 'name').populate('actorUserId', 'name').lean(),
      InventoryAdjustment.countDocuments(filter)
    ]);
    const adjustments = entries.map(entry => ({ ...entry, productName: entry.productId?.name || 'Product', actorName: entry.actorUserId?.name || 'Administrator', kind: 'adjustment' }));
    res.json({ adjustments, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

router.get('/locations/summary', requirePermission('delivery:read'), async (req, res, next) => {
  try {
    const rawLocations = await DeliveryLocation.find(locationScope(req)).lean();
    const locations = rawLocations.map(locationState);
    const byZone = {};
    for (const location of locations) {
      byZone[location.zone] = (byZone[location.zone] || 0) + 1;
    }
    const summary = {
      total: locations.length,
      active: locations.filter(location => location.active).length,
      inactive: locations.filter(location => !location.active).length,
      modified: locations.filter(location => location.modified).length,
      custom: locations.filter(location => location.custom).length,
      verified: locations.filter(location => location.coordinatesVerified).length,
      missingFromApproved: approvedLocations.filter(record => !locations.some(location => location.slug === record.slug)).length,
      byZone
    };
    res.json(summary);
  } catch (error) { logRouteError('locations/summary', error); next(error); }
});

router.get('/reports/overview', requirePermission('reports:read'), async (req, res, next) => {
  try {
    const days = Math.max(1, parseInt(req.query.days, 10) || 30);
    const now = new Date();
    const currentStart = new Date(now); currentStart.setDate(currentStart.getDate() - (days - 1)); currentStart.setHours(0, 0, 0, 0);
    const previousStart = new Date(currentStart); previousStart.setDate(previousStart.getDate() - days);
    const previousEnd = new Date(currentStart);
    const filter = { ...shopDataScope(req), createdAt: { $gte: previousStart, $lt: now } };

    const orders = await Order.find(filter).select('createdAt total status payment').lean();
    const current = orders.filter(order => new Date(order.createdAt) >= currentStart && order.status !== 'cancelled');
    const previous = orders.filter(order => new Date(order.createdAt) >= previousStart && new Date(order.createdAt) < previousEnd && order.status !== 'cancelled');
    const salesCurrent = current.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const salesPrevious = previous.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const orderCountCurrent = current.length;
    const orderCountPrevious = previous.length;
    const average = orderCountCurrent ? salesCurrent / orderCountCurrent : 0;
    const averagePrevious = orderCountPrevious ? salesPrevious / orderCountPrevious : 0;

    const grouped = [];
    for (let index = 0; index < days; index += 1) {
      const date = new Date(currentStart);
      date.setDate(date.getDate() + index);
      const key = date.toISOString().slice(0, 10);
      const dayOrders = current.filter(order => order.createdAt && new Date(order.createdAt).toISOString().slice(0, 10) === key);
      grouped.push({
        date: key,
        sales: dayOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
        orders: dayOrders.length
      });
    }

    const outstanding = orders.filter(order => order.status !== 'cancelled' && ['pending', 'awaiting_delivery_confirmation', 'pay_on_delivery'].includes(order.payment && order.payment.status));
    const paidSales = orders.filter(order => order.status !== 'cancelled' && order.payment && order.payment.status === 'paid').reduce((sum, order) => sum + (Number(order.total) || 0), 0);

    res.json({
      current: { sales: salesCurrent, orders: orderCountCurrent, average },
      change: {
        sales: Number(percentDelta(salesCurrent, salesPrevious).toFixed(1)),
        orders: Number(percentDelta(orderCountCurrent, orderCountPrevious).toFixed(1)),
        average: Number(percentDelta(average, averagePrevious).toFixed(1))
      },
      payments: {
        outstanding: { sales: outstanding.reduce((sum, order) => sum + (Number(order.total) || 0), 0), orders: outstanding.length },
        paid: { sales: paidSales }
      },
      series: grouped,
      grouped,
      topProducts: [],
      topAreas: []
    });
  } catch (error) { next(error); }
});

router.get('/reports/sales', requirePermission('reports:read'), async (req, res, next) => {
  try {
    const from = req.query.from || null;
    const to = req.query.to || null;
    const group = ['day', 'week', 'month'].includes(req.query.group) ? req.query.group : 'day';
    const filter = { ...shopDataScope(req), status: { $ne: 'cancelled' } };
    if (from) filter.createdAt = { ...(filter.createdAt || {}), $gte: new Date(from) };
    if (to) {
      const nextTo = new Date(to); nextTo.setHours(23, 59, 59, 999);
      filter.createdAt = { ...(filter.createdAt || {}), $lte: nextTo };
    }
    if (filter.createdAt && Object.values(filter.createdAt).some(value => Number.isNaN(new Date(value).getTime()))) return res.status(400).json({ message: 'Provide valid report dates.' });

    const orders = await Order.find(filter).select('createdAt total status payment items delivery subtotal').lean();
    const totals = { sales: 0, orders: orders.length, items: 0, average: 0, deliveryFees: 0, productSales: 0 };
    for (const order of orders) {
      totals.sales += Number(order.total) || 0;
      totals.items += (order.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      totals.deliveryFees += Number(order.delivery && order.delivery.fee) || 0;
      totals.productSales += (Number(order.subtotal) || 0);
    }
    totals.average = orders.length ? totals.sales / orders.length : 0;

    const series = [];
    const seen = new Map();
    for (const order of orders) {
      const date = new Date(order.createdAt);
      let key = date.toISOString().slice(0, 10);
      if (group === 'month') key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
      if (group === 'week') {
        const weekStart = new Date(date); weekStart.setUTCDate(date.getUTCDate() - date.getUTCDay());
        key = weekStart.toISOString().slice(0, 10);
      }
      if (!seen.has(key)) seen.set(key, { date: key, sales: 0, orders: 0, items: 0, deliveryFees: 0 });
      const row = seen.get(key);
      row.sales += Number(order.total) || 0;
      row.orders += 1;
      row.items += (order.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      row.deliveryFees += Number(order.delivery && order.delivery.fee) || 0;
    }
    for (const row of [...seen.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)))) series.push(row);

    const byStatus = {};
    const byPayment = {};
    for (const order of orders) {
      byStatus[order.status] = byStatus[order.status] || { orders: 0, value: 0 };
      byStatus[order.status].orders += 1;
      byStatus[order.status].value += Number(order.total) || 0;
      const key = order.payment && order.payment.status ? order.payment.status : 'pending';
      byPayment[key] = byPayment[key] || { method: order.payment && order.payment.method ? order.payment.method : 'pod', status: key, orders: 0, sales: 0 };
      byPayment[key].orders += 1;
      byPayment[key].sales += Number(order.total) || 0;
    }

    res.json({ totals, series, byStatus, byPayment: Object.values(byPayment) });
  } catch (error) { next(error); }
});

router.get('/reports/products', requirePermission('reports:read'), async (req, res, next) => {
  try {
    const from = req.query.from || null;
    const to = req.query.to || null;
    const filter = { ...shopDataScope(req), status: { $ne: 'cancelled' } };
    if (from) filter.createdAt = { ...(filter.createdAt || {}), $gte: new Date(from) };
    if (to) {
      const nextTo = new Date(to); nextTo.setHours(23, 59, 59, 999);
      filter.createdAt = { ...(filter.createdAt || {}), $lte: nextTo };
    }
    if (filter.createdAt && Object.values(filter.createdAt).some(value => Number.isNaN(new Date(value).getTime()))) return res.status(400).json({ message: 'Provide valid report dates.' });
    const orders = await Order.find(filter).select('createdAt total status items').lean();
    const map = new Map();
    for (const order of orders) {
      for (const item of order.items || []) {
        const key = String(item.productId || item.name);
        const entry = map.get(key) || { name: item.name || 'Product', category: item.category || '', units: 0, orders: 0, revenue: 0 };
        entry.units += Number(item.qty) || 0;
        entry.orders += 1;
        entry.revenue += Number(item.lineTotal) || 0;
        map.set(key, entry);
      }
    }
    const products = [...map.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
    res.json({ products, totals: { revenue: products.reduce((sum, row) => sum + row.revenue, 0), units: products.reduce((sum, row) => sum + row.units, 0) } });
  } catch (error) { next(error); }
});

router.get('/reports/customers', requirePermission('reports:read'), async (req, res, next) => {
  try {
    const filter = shopDataScope(req);
    const [customers, total] = await Promise.all([
      Customer.find(filter).sort({ orderTotal: -1 }).limit(10).select('name phone orderCount orderTotal lastOrderAt email').lean(),
      Customer.countDocuments(filter)
    ]);
    const [spendResult] = await Customer.aggregate([{ $match: filter }, { $group: { _id: null, spend: { $sum: { $ifNull: ['$orderTotal', 0] } } } }]);
    const totals = { customers: total, newCustomers: customers.filter(customer => customer.orderCount === 1).length, returningCustomers: customers.filter(customer => customer.orderCount > 1).length, repeatBuyers: customers.filter(customer => customer.orderCount > 1).length, spend: spendResult?.spend || 0 };
    const top = customers.map(customer => ({
      customerId: customer._id,
      name: customer.name,
      phone: customer.phone,
      orders: Number(customer.orderCount) || 0,
      spend: Number(customer.orderTotal) || 0,
      lastOrderAt: customer.lastOrderAt,
      isNew: (Number(customer.orderCount) || 0) === 1,
      linked: !!customer.email,
      email: customer.email || ''
    }));
    res.json({ totals, top });
  } catch (error) { next(error); }
});

router.get('/reports/delivery', requirePermission('reports:read'), async (req, res, next) => {
  try {
    const filter = shopDataScope(req);
    const orderFilter = { ...filter, status: { $ne: 'cancelled' } };
    if (req.query.from) orderFilter.createdAt = { $gte: new Date(req.query.from) };
    if (req.query.to) { const end = new Date(req.query.to); end.setHours(23, 59, 59, 999); orderFilter.createdAt = { ...(orderFilter.createdAt || {}), $lte: end }; }
    const [rows, locations] = await Promise.all([Order.find(orderFilter).select('total delivery createdAt').lean(), DeliveryLocation.find(locationScope(req)).select('slug name zone').lean()]);
    const methods = new Map(), zones = new Map(), areas = new Map();
    const bucket = (map, key) => { if (!map.has(key)) map.set(key, { key, orders: 0, sales: 0, fees: 0 }); return map.get(key); };
    const known = new Map(locations.map(location => [location.slug, { key: location.slug, name: location.name, zone: location.zone, orders: 0, sales: 0, fees: 0, feesPending: false }]));
    let sales = 0, fees = 0, feesPending = 0;
    for (const order of rows) {
      const delivery = order.delivery || {};
      const method = delivery.method || 'unknown';
      const zone = delivery.zone || 'unknown';
      const total = Number(order.total) || 0;
      const fee = Number(delivery.fee) || 0;
      const pending = !!delivery.feePending;
      sales += total; fees += fee; if (pending) feesPending += 1;
      for (const row of [bucket(methods, method), bucket(zones, zone)]) { row.orders += 1; row.sales += total; row.fees += fee; }
      const area = known.get(delivery.locationSlug) || areas.get(delivery.locationSlug || 'unknown') || { key: delivery.locationSlug || 'unknown', name: delivery.locationName || 'Unknown', zone, orders: 0, sales: 0, fees: 0, feesPending: false };
      area.orders += 1; area.sales += total; area.fees += fee; area.feesPending ||= pending;
      areas.set(area.key, area);
    }
    const areaRows = [...known.values()].map(location => areas.get(location.key) || location).filter(area => area.orders).sort((a, b) => b.sales - a.sales).slice(0, 10);
    res.json({ totals: { sales, orders: rows.length, fees, feesPending }, byMethod: [...methods.values()], byZone: [...zones.values()], areas: areaRows });
  } catch (error) { next(error); }
});

router.get('/settings', requireRole('super_admin'), async (req, res, next) => {
  try {
    const settings = await loadSettings(settingsScope(req));
    settings.verifiedLocations = await DeliveryLocation.countDocuments({ ...locationScope(req), active: true, coordinatesVerified: true });
    res.json({ settings });
  } catch (error) { next(error); }
});

router.put('/settings', requireRole('super_admin'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const updates = {};
    if (body.parcelFee !== undefined) {
      const fee = body.parcelFee === '' || body.parcelFee === null ? null : Number(body.parcelFee);
      if (fee !== null && (!Number.isFinite(fee) || fee < 0)) return res.status(400).json({ message: 'Parcel fee must be a positive number or blank.' });
      updates.parcelFee = fee;
    }
    if (body.lowStockThreshold !== undefined && Number.isInteger(Number(body.lowStockThreshold)) && Number(body.lowStockThreshold) >= 1 && Number(body.lowStockThreshold) <= 1000) updates.lowStockThreshold = Number(body.lowStockThreshold);
    if (body.gpsMatchingEnabled !== undefined) updates.gpsMatchingEnabled = !!body.gpsMatchingEnabled;
    ['gpsMaxAccuracyM', 'gpsDefaultRadiusKm'].forEach(key => {
      if (body[key] !== undefined && Number.isFinite(Number(body[key])) && Number(body[key]) > 0) updates[key] = Number(body[key]);
    });
    await Promise.all(Object.entries(updates).map(([key, value]) => Setting.updateOne({ ...settingsScope(req), key }, { $set: { value }, $setOnInsert: { shopId: req.shopId || null } }, { upsert: true })));
    await audit(req, 'delivery_settings.updated', 'Setting', '', { keys: Object.keys(updates) });
    const settings = await loadSettings(settingsScope(req));
    settings.verifiedLocations = await DeliveryLocation.countDocuments({ ...locationScope(req), active: true, coordinatesVerified: true });
    res.json({ settings });
  } catch (error) { next(error); }
});

router.get('/locations', requirePermission('delivery:read'), async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const filter = locationScope(req);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q) {
      filter.$or = [
        { name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
        { aliases: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
      ];
    }
    if (req.query.zone) filter.zone = req.query.zone;
    if (req.query.deliveryType) filter.deliveryType = req.query.deliveryType;
    if (req.query.active !== undefined) filter.active = req.query.active === 'true';
    const modifiedOnly = req.query.modified === 'true';
    if (req.query.verified !== undefined) filter.coordinatesVerified = req.query.verified === 'true';

    let locations = (await DeliveryLocation.find(filter).sort({ name: 1 }).lean()).map(locationState);
    if (modifiedOnly) locations = locations.filter(location => location.modified);
    if (req.query.custom === 'true') locations = locations.filter(location => location.custom);
    if (req.query.sort === 'fee') locations.sort((a, b) => (a.fee ?? Number.MAX_SAFE_INTEGER) - (b.fee ?? Number.MAX_SAFE_INTEGER));
    else if (req.query.sort === 'zone') locations.sort((a, b) => a.zone.localeCompare(b.zone) || a.name.localeCompare(b.name));
    const total = locations.length;
    locations = locations.slice((page - 1) * limit, page * limit);
    res.json({ locations, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { logRouteError('locations', error); next(error); }
});

router.post('/locations/import-standard', requirePermission('delivery:manage'), async (req, res, next) => {
  try {
    const filter = locationScope(req);
    const current = await DeliveryLocation.find(filter).select('slug').lean();
    const present = new Set(current.map(location => location.slug));
    const missing = approvedLocations.filter(record => !present.has(record.slug));
    if (!missing.length) return res.json({ added: 0 });
    const shopId = req.adminUser.role === 'super_admin' ? (req.adminUser.shopId || null) : req.shopId;
    await DeliveryLocation.insertMany(missing.map(record => ({ ...record, shopId })), { ordered: false });
    await audit(req, 'delivery_locations.imported', 'DeliveryLocation', '', { added: missing.length });
    res.status(201).json({ added: missing.length });
  } catch (error) { next(error); }
});

router.post('/locations/bulk', requirePermission('delivery:manage'), async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids : [];
    const active = req.body && req.body.action === 'activate' ? true : req.body && req.body.action === 'deactivate' ? false : null;
    if (!ids.length || ids.length > 100 || active === null) return res.status(400).json({ message: 'Choose up to 100 locations and a valid availability action.' });
    const result = await DeliveryLocation.updateMany({ _id: { $in: ids }, ...locationScope(req) }, { $set: { active } });
    await audit(req, `delivery_locations.${active ? 'activated' : 'deactivated'}`, 'DeliveryLocation', '', { modified: result.modifiedCount });
    res.json({ modified: result.modifiedCount });
  } catch (error) { next(error); }
});

router.post('/locations/:id/restore-approved', requirePermission('delivery:manage'), async (req, res, next) => {
  try {
    const location = await DeliveryLocation.findOne({ _id: req.params.id, ...locationScope(req) });
    if (!location) return res.status(404).json({ message: 'Location not found.' });
    const approved = approvedLocations.find(record => record.slug === location.slug);
    if (!approved) return res.status(400).json({ message: 'This location has no approved settings.' });
    for (const key of ['zone', 'deliveryType', 'fee', 'paymentOnDelivery']) location[key] = approved[key];
    await location.save();
    await audit(req, 'delivery_location.restored', 'DeliveryLocation', location._id, { fields: ['zone', 'deliveryType', 'fee', 'paymentOnDelivery'] });
    res.json({ location: locationState(location.toObject()) });
  } catch (error) { next(error); }
});

router.patch('/locations/:id', requirePermission('delivery:manage'), async (req, res, next) => {
  try {
    const current = await DeliveryLocation.findOne({ _id: req.params.id, ...locationScope(req) });
    if (!current) return res.status(404).json({ message: 'Location not found.' });
    const data = pickLocation(req.body || {});
    const nextLat = data.latitude !== undefined ? data.latitude : current.latitude;
    const nextLng = data.longitude !== undefined ? data.longitude : current.longitude;
    if ((data.coordinatesVerified ?? current.coordinatesVerified) && (nextLat === null || nextLng === null)) {
      return res.status(400).json({ message: 'Verified coordinates need both latitude and longitude.' });
    }
    current.set(data);
    await current.save();
    await audit(req, 'delivery_location.updated', 'DeliveryLocation', current._id, { fields: Object.keys(data) });
    res.json({ location: locationState(current.toObject()) });
  } catch (error) { next(error); }
});

router.post('/locations', requirePermission('delivery:manage'), async (req, res, next) => {
  try {
    const data = pickLocation(req.body || {});
    if (!data.name) return res.status(400).json({ message: 'Name is required.' });
    const shopId = req.adminUser.role === 'super_admin' ? (req.adminUser.shopId || null) : req.shopId;
    const location = await DeliveryLocation.create({ shopId, slug: slugify(data.name), ...data });
    await audit(req, 'delivery_location.created', 'DeliveryLocation', location._id, { name: location.name });
    res.status(201).json({ location: locationState(location.toObject()) });
  } catch (error) { next(error); }
});

module.exports = router;
