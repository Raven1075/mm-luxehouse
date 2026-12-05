const crypto = require('node:crypto');

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_IP_LIMIT = 8;
const IP_LIMIT = 30;
const IDLE_SESSION_MS = 30 * 60 * 1000;

function digest(value) {
  return crypto.createHash('sha256').update(String(value || 'unknown')).digest('hex');
}

function loginWindow(now = Date.now()) {
  const start = Math.floor(now / LOGIN_WINDOW_MS) * LOGIN_WINDOW_MS;
  return { start, end: start + LOGIN_WINDOW_MS };
}

function loginAttemptKeys(ip, email, now = Date.now()) {
  const { start } = loginWindow(now);
  return {
    ipKey: `admin-login:ip:${digest(ip)}:${start}`,
    accountIpKey: `admin-login:account-ip:${digest(`${normaliseIp(ip)}|${String(email || '').trim().toLowerCase() || 'invalid'}`)}:${start}`
  };
}

function normaliseIp(value) {
  return String(value || 'unknown').trim().slice(0, 100);
}

function sessionIdleExpired(session, now = Date.now()) {
  const lastSeen = session && (session.lastSeenAt || session.createdAt);
  const lastSeenTime = lastSeen ? new Date(lastSeen).getTime() : 0;
  return !Number.isFinite(lastSeenTime) || now - lastSeenTime >= IDLE_SESSION_MS;
}

module.exports = {
  LOGIN_WINDOW_MS,
  ACCOUNT_IP_LIMIT,
  IP_LIMIT,
  IDLE_SESSION_MS,
  loginWindow,
  loginAttemptKeys,
  sessionIdleExpired
};
