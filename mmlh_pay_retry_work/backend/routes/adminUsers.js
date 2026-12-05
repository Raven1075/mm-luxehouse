const express = require('express');
const AdminUser = require('../models/AdminUser');
const Shop = require('../models/Shop');
const { ROLES, PERMISSIONS } = require('../models/AdminUser');
const { normaliseEmail, hashPassword, publicUser } = require('../services/adminAuth');
const { requireRole, dataScope } = require('../middleware/adminAuth');
const { audit } = require('../services/audit');

const router = express.Router();

function cleanName(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 100) : '';
}

function permittedValues(values) {
  return Array.isArray(values) ? [...new Set(values.filter(value => PERMISSIONS.includes(value)))] : [];
}

function canManage(req, role, shopId) {
  if (req.adminUser.role === 'super_admin') return ROLES.includes(role);
  return req.adminUser.role === 'shop_admin' && role === 'staff' && String(req.adminUser.shopId) === String(shopId);
}

router.get('/', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const filter = req.adminUser.role === 'super_admin' && !req.shopId ? {} : { shopId: req.shopId };
    const users = await AdminUser.find(filter).sort({ name: 1 }).lean();
    res.json({ users: users.map(publicUser) });
  } catch (error) { next(error); }
});

router.post('/', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = cleanName(body.name);
    const email = normaliseEmail(body.email);
    const role = body.role;
    const shopId = req.adminUser.role === 'super_admin' ? (body.shopId || req.shopId || null) : req.adminUser.shopId;
    if (!name || !email || !canManage(req, role, shopId)) return res.status(400).json({ message: 'Provide a valid administrator account configuration.' });
    if (role !== 'super_admin' && !(await Shop.exists({ _id: shopId, active: true }))) return res.status(400).json({ message: 'Assign a valid active shop.' });
    const user = await AdminUser.create({ name, email, role, shopId: role === 'super_admin' ? null : shopId, permissions: role === 'staff' ? permittedValues(body.permissions) : [], passwordHash: await hashPassword(body.password) });
    await audit(req, 'admin_user.created', 'AdminUser', user._id, { role: user.role, shopId: user.shopId, email: user.email });
    res.status(201).json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

router.patch('/:id', requireRole('super_admin', 'shop_admin'), async (req, res, next) => {
  try {
    const user = await AdminUser.findOne({ _id: req.params.id, ...(req.adminUser.role === 'super_admin' && !req.shopId ? {} : { shopId: req.shopId }) }).select('+passwordHash');
    if (!user) return res.status(404).json({ message: 'Administrator not found.' });
    const body = req.body || {};
    if (req.adminUser.role === 'shop_admin' && (user.role !== 'staff' || String(user.shopId) !== String(req.adminUser.shopId))) {
      return res.status(403).json({ message: 'You cannot modify this administrator account.' });
    }
    const nextRole = body.role === undefined ? user.role : body.role;
    const nextShopId = req.adminUser.role === 'super_admin' ? (body.shopId === undefined ? user.shopId : body.shopId) : req.adminUser.shopId;
    if (!canManage(req, nextRole, nextShopId)) return res.status(403).json({ message: 'You cannot modify this administrator account.' });
    if (nextRole !== 'super_admin' && !(await Shop.exists({ _id: nextShopId, active: true }))) return res.status(400).json({ message: 'Assign a valid active shop.' });
    if (String(user._id) === String(req.adminUser._id) && body.active === false) return res.status(400).json({ message: 'You cannot deactivate your own account.' });
    if (body.name !== undefined) { const name = cleanName(body.name); if (!name) return res.status(400).json({ message: 'Name is required.' }); user.name = name; }
    if (body.active !== undefined) user.active = !!body.active;
    if (body.password !== undefined) user.passwordHash = await hashPassword(body.password);
    user.role = nextRole;
    user.shopId = nextRole === 'super_admin' ? null : nextShopId;
    user.permissions = nextRole === 'staff' ? permittedValues(body.permissions === undefined ? user.permissions : body.permissions) : [];
    await user.save();
    if (body.active === false || body.password !== undefined) await require('../models/AdminSession').deleteMany({ userId: user._id });
    await audit(req, 'admin_user.updated', 'AdminUser', user._id, { role: user.role, shopId: user.shopId, active: user.active });
    res.json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

module.exports = router;
