const express = require('express');
const Customer = require('../models/Customer');
const Order = require('../models/Order');
const { requirePermission, dataScope } = require('../middleware/adminAuth');

const router = express.Router();

function scope(req) {
  return dataScope(req);
}

function shopDataScope(req) {
  if (req.adminUser.role === 'super_admin' && !req.shopId) return {};
  const selectedShop = req.shopId ? { shopId: req.shopId } : null;
  return selectedShop ? { $or: [selectedShop, { shopId: null }] } : { shopId: null };
}

function numberInRange(value, fallback, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

function escapedPattern(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

router.get('/', requirePermission('customers:read'), async (req, res, next) => {
  try {
    const page = numberInRange(req.query.page, 1, 1, 1000000);
    const limit = numberInRange(req.query.limit, 25, 1, 100);
    const filter = shopDataScope(req);
    const query = typeof req.query.query === 'string' ? req.query.query.trim().slice(0, 80) : '';
    if (query) {
      const pattern = new RegExp(escapedPattern(query), 'i');
      filter.$and = [{ $or: [{ name: pattern }, { phone: pattern }, { email: pattern }] }];
    }
    if (req.query.repeat === 'true') filter.orderCount = { $gt: 1 };
    const sort = req.query.sort === 'spend' ? { orderTotal: -1, name: 1 }
      : req.query.sort === 'orders' ? { orderCount: -1, name: 1 }
        : req.query.sort === 'newest' ? { createdAt: -1, name: 1 }
          : req.query.sort === 'name' ? { name: 1 }
            : { lastOrderAt: -1, name: 1 };
    const [customers, total] = await Promise.all([Customer.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), Customer.countDocuments(filter)]);
    res.json({ customers, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

router.get('/:id', requirePermission('customers:read'), async (req, res, next) => {
  try {
    const customer = await Customer.findOne({ _id: req.params.id, ...shopDataScope(req) }).lean();
    if (!customer) return res.status(404).json({ message: 'Customer not found.' });
    const orders = await Order.find({ customerId: customer._id, ...shopDataScope(req) }).sort({ createdAt: -1 }).limit(100).lean();
    const completed = orders.filter(order => order.status !== 'cancelled');
    const allOrders = orders.length ? await Order.find({ customerId: customer._id, ...shopDataScope(req) }).sort({ createdAt: 1 }).select('createdAt').limit(100).lean() : [];
    const stats = {
      orders: completed.length,
      cancelled: orders.length - completed.length,
      spend: completed.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
      average: completed.length ? completed.reduce((sum, order) => sum + (Number(order.total) || 0), 0) / completed.length : 0,
      firstOrderAt: allOrders.length ? allOrders[0].createdAt : null,
      lastOrderAt: orders.length ? orders[0].createdAt : null
    };
    res.json({ customer, orders, stats });
  } catch (error) { next(error); }
});

router.patch('/:id', requirePermission('customers:manage'), async (req, res, next) => {
  try {
    const customer = await Customer.findOne({ _id: req.params.id, ...shopDataScope(req) });
    if (!customer) return res.status(404).json({ message: 'Customer not found.' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : customer.name;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : customer.email;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 1000) : customer.notes;
    if (!name || name.length > 100 || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ message: 'Provide a valid name and email address.' });
    customer.name = name;
    customer.email = email;
    customer.notes = notes;
    await customer.save();
    await require('../services/audit').audit(req, 'customer.updated', 'Customer', customer._id, { fields: ['name', 'email', 'notes'] });
    res.json({ customer });
  } catch (error) { next(error); }
});

module.exports = router;
