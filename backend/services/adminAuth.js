const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const PASSWORD_MIN_LENGTH = 12;

function normaliseEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH || password.length > 256) {
    return `Password must be between ${PASSWORD_MIN_LENGTH} and 256 characters.`;
  }
  return null;
}

async function hashPassword(password) {
  const error = validatePassword(password);
  if (error) throw Object.assign(new Error(error), { status: 400 });
  const salt = crypto.randomBytes(16).toString('base64url');
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${Buffer.from(derived).toString('base64url')}`;
}

async function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || password.length > 256 || typeof encoded !== 'string') return false;
  const [algorithm, salt, expected] = encoded.split('$');
  if (algorithm !== 'scrypt' || !salt || !expected) return false;
  const actual = await scrypt(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, 'base64url');
  return expectedBuffer.length === actual.length && crypto.timingSafeEqual(expectedBuffer, actual);
}

function createSessionToken() {
  return crypto.randomBytes(48).toString('base64url');
}

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function publicUser(user) {
  return {
    id: String(user._id),
    shopId: user.shopId ? String(user.shopId) : null,
    name: user.name,
    email: user.email,
    role: user.role,
    permissions: user.permissions || [],
    active: user.active,
    lastLoginAt: user.lastLoginAt || null
  };
}

module.exports = { PASSWORD_MIN_LENGTH, normaliseEmail, validatePassword, hashPassword, verifyPassword, createSessionToken, hashSessionToken, publicUser };
