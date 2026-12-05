const express = require('express');
const AdminUser = require('../models/AdminUser');
const AdminSession = require('../models/AdminSession');
const { normaliseEmail, verifyPassword, createSessionToken, hashSessionToken, publicUser, validatePassword, hashPassword } = require('../services/adminAuth');
const { requireAdmin } = require('../middleware/adminAuth');
const { audit } = require('../services/audit');

const router = express.Router();
const attempts = new Map();
const SESSION_HOURS = 12;

function loginLimiter(req, res, next) {
  const now = Date.now();
  const recent = (attempts.get(req.ip) || []).filter(time => now - time < 15 * 60 * 1000);
  if (recent.length >= 8) return res.status(429).json({ message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' });
  recent.push(now);
  attempts.set(req.ip, recent);
  next();
}

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = normaliseEmail(req.body && req.body.email);
    const password = req.body && req.body.password;
    const user = email ? await AdminUser.findOne({ email }).select('+passwordHash') : null;
    if (!user || !user.active || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).json({ message: 'Incorrect email or password.' });
    }
    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
    await AdminSession.create({ userId: user._id, tokenHash: hashSessionToken(token), expiresAt, createdIp: req.ip || '' });
    user.lastLoginAt = new Date();
    await user.save();
    req.adminUser = user;
    await audit(req, 'admin.login', 'AdminUser', user._id, { email: user.email });
    res.json({ token, expiresAt, user: publicUser(user) });
  } catch (error) { next(error); }
});

router.post('/logout', requireAdmin, async (req, res, next) => {
  try {
    await AdminSession.deleteOne({ _id: req.adminSession._id });
    await audit(req, 'admin.logout', 'AdminSession', req.adminSession._id);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/me', requireAdmin, async (req, res, next) => {
  try { res.json({ user: publicUser(req.adminUser), expiresAt: req.adminSession.expiresAt }); } catch (error) { next(error); }
});

router.post('/password', requireAdmin, async (req, res, next) => {
  try {
    const currentPassword = req.body && req.body.currentPassword;
    const nextPassword = req.body && req.body.newPassword;
    if (typeof currentPassword !== 'string' || typeof nextPassword !== 'string') {
      return res.status(400).json({ message: 'Enter your current password and a new password.' });
    }
    const user = await AdminUser.findById(req.adminUser._id).select('+passwordHash');
    if (!user || !user.active || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(401).json({ message: 'The current password is incorrect.' });
    }
    const error = validatePassword(nextPassword);
    if (error) return res.status(400).json({ message: error });
    user.passwordHash = await hashPassword(nextPassword);
    await user.save();
    await AdminSession.deleteMany({ userId: user._id });
    await audit(req, 'admin.password_changed', 'AdminUser', user._id, { email: user.email });
    res.status(204).end();
  } catch (error) { next(error); }
});

module.exports = router;
