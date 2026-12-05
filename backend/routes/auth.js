const express = require('express');
const AdminUser = require('../models/AdminUser');
const AdminSession = require('../models/AdminSession');
const AdminLoginAttempt = require('../models/AdminLoginAttempt');
const { normaliseEmail, verifyPassword, createSessionToken, hashSessionToken, publicUser, validatePassword, hashPassword } = require('../services/adminAuth');
const { loginWindow, loginAttemptKeys, ACCOUNT_IP_LIMIT, IP_LIMIT } = require('../services/adminLoginSecurity');
const { requireAdmin } = require('../middleware/adminAuth');
const { audit } = require('../services/audit');

const router = express.Router();
const SESSION_HOURS = 12;

router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  next();
});

async function readAttemptCount(key) {
  const record = await AdminLoginAttempt.findOne({ key }).select('count').lean();
  return record ? record.count : 0;
}

async function recordFailedAttempt(key, expiresAt) {
  try {
    return await AdminLoginAttempt.findOneAndUpdate(
      { key },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).select('count').lean();
  } catch (error) {
    // A concurrent first attempt can race on the unique key during upsert.
    if (error && error.code === 11000) {
      return AdminLoginAttempt.findOneAndUpdate({ key }, { $inc: { count: 1 } }, { new: true })
        .select('count').lean();
    }
    throw error;
  }
}

function tooManyAttempts(res, windowEnd) {
  const retryAfter = Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000));
  res.setHeader('Retry-After', String(retryAfter));
  return res.status(429).json({ message: 'Too many sign-in attempts. Please wait before trying again.' });
}

router.post('/login', async (req, res, next) => {
  try {
    const email = normaliseEmail(req.body && req.body.email);
    const password = req.body && req.body.password;
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const { end } = loginWindow(now);
    const { ipKey, accountIpKey } = loginAttemptKeys(ip, email, now);

    // Persistent, atomic MongoDB counters work across Render restarts and instances.
    const [ipCount, accountIpCount] = await Promise.all([
      readAttemptCount(ipKey),
      readAttemptCount(accountIpKey)
    ]);
    if (ipCount >= IP_LIMIT || accountIpCount >= ACCOUNT_IP_LIMIT) return tooManyAttempts(res, end);

    const user = email ? await AdminUser.findOne({ email }).select('+passwordHash') : null;
    if (!user || !user.active || !(await verifyPassword(password, user.passwordHash))) {
      const expiresAt = new Date(end + 60 * 60 * 1000);
      const [ipAttempt, accountAttempt] = await Promise.all([
        recordFailedAttempt(ipKey, expiresAt),
        recordFailedAttempt(accountIpKey, expiresAt)
      ]);
      if (ipAttempt.count >= IP_LIMIT || accountAttempt.count >= ACCOUNT_IP_LIMIT) return tooManyAttempts(res, end);
      return res.status(401).json({ message: 'Incorrect email or password.' });
    }

    // A valid sign-in clears only this account/IP failure bucket; successful
    // sign-ins never increment either limiter. Keep the broader IP bucket.
    await AdminLoginAttempt.deleteOne({ key: accountIpKey });

    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
    await AdminSession.create({ userId: user._id, tokenHash: hashSessionToken(token), expiresAt, createdIp: ip || '' });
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
