const AdminSession = require('../models/AdminSession');
const AdminUser = require('../models/AdminUser');
const { hashSessionToken } = require('../services/adminAuth');
const { sessionIdleExpired } = require('../services/adminLoginSecurity');

function tokenFromRequest(req) {
  const value = req.get('authorization') || '';
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

async function requireAdmin(req, res, next) {
  try {
    const token = tokenFromRequest(req);
    if (!token) return res.status(401).json({ message: 'Administrator authentication is required.' });
    const session = await AdminSession.findOne({ tokenHash: hashSessionToken(token), expiresAt: { $gt: new Date() } }).lean();
    if (!session) return res.status(401).json({ message: 'Your session is invalid or has expired.' });
    if (sessionIdleExpired(session)) {
      await AdminSession.deleteOne({ _id: session._id });
      return res.status(401).json({ message: 'Your session expired after inactivity. Please sign in again.' });
    }
    const user = await AdminUser.findById(session.userId).lean();
    if (!user || !user.active) return res.status(401).json({ message: 'Your administrator account is inactive.' });
    req.adminSession = session;
    req.adminUser = user;
    req.shopId = user.shopId || null;
    const requestedShop = req.get('x-shop-id');
    if (user.role === 'super_admin' && requestedShop) {
      if (!await require('../models/Shop').exists({ _id: requestedShop, active: true })) {
        return res.status(400).json({ message: 'Choose a valid active shop.' });
      }
      req.shopId = requestedShop;
    }
    if (user.role === 'super_admin' && !requestedShop && req.baseUrl === '/api/admin') {
      const Shop = require('../models/Shop');
      const shop = await Shop.findOne({ isDefault: true, active: true }).select('_id').lean()
        || await Shop.findOne({ active: true }).sort({ createdAt: 1 }).select('_id').lean();
      if (shop) req.shopId = shop._id;
    }
    AdminSession.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
    next();
  } catch (error) { next(error); }
}

function hasPermission(user, permission) {
  if (user.role === 'super_admin' || user.role === 'shop_admin') return true;
  return user.permissions.includes(permission);
}

function dataScope(req) {
  return req.adminUser.role === 'super_admin' && !req.shopId ? {} : { shopId: req.shopId || null };
}

function requirePermission(permission) {
  return (req, res, next) => hasPermission(req.adminUser, permission)
    ? next()
    : res.status(403).json({ message: 'You do not have permission for this action.' });
}

function requireRole(...roles) {
  return (req, res, next) => roles.includes(req.adminUser.role)
    ? next()
    : res.status(403).json({ message: 'You do not have permission for this action.' });
}

module.exports = { tokenFromRequest, requireAdmin, requirePermission, requireRole, dataScope };
