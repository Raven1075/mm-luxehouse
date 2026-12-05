const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LOGIN_WINDOW_MS,
  ACCOUNT_IP_LIMIT,
  IP_LIMIT,
  IDLE_SESSION_MS,
  loginWindow,
  loginAttemptKeys,
  sessionIdleExpired
} = require('../services/adminLoginSecurity');

test('login throttling uses fixed 15-minute windows', () => {
  const now = 1_800_000_123_456;
  const window = loginWindow(now);
  assert.equal(window.end - window.start, LOGIN_WINDOW_MS);
  assert.ok(window.start <= now && window.end > now);
});

test('login attempt keys are opaque and scoped to IP plus normalized account', () => {
  const now = 1_800_000_123_456;
  const keys = loginAttemptKeys('203.0.113.10', 'Admin@Example.com', now);
  assert.match(keys.ipKey, /^admin-login:ip:[a-f0-9]{64}:\d+$/);
  assert.match(keys.accountIpKey, /^admin-login:account-ip:[a-f0-9]{64}:\d+$/);
  assert.equal(loginAttemptKeys('203.0.113.10', 'admin@example.com', now).accountIpKey, keys.accountIpKey);
  assert.notEqual(loginAttemptKeys('203.0.113.11', 'admin@example.com', now).accountIpKey, keys.accountIpKey);
  assert.equal(ACCOUNT_IP_LIMIT, 8);
  assert.equal(IP_LIMIT, 30);
});

test('administrator sessions expire after 30 minutes without activity', () => {
  const now = 1_800_000_000_000;
  assert.equal(IDLE_SESSION_MS, 30 * 60 * 1000);
  assert.equal(sessionIdleExpired({ lastSeenAt: new Date(now - IDLE_SESSION_MS + 1) }, now), false);
  assert.equal(sessionIdleExpired({ lastSeenAt: new Date(now - IDLE_SESSION_MS) }, now), true);
  assert.equal(sessionIdleExpired({ createdAt: new Date(now - IDLE_SESSION_MS - 1) }, now), true);
  assert.equal(sessionIdleExpired({}, now), true);
});
