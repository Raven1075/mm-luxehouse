const { createClient } = require('redis');

const STOREFRONT_CATALOGUE_KEY = 'mm-luxe:storefront-catalogue:v1';
const STOREFRONT_HOME_CATALOGUE_KEY = 'mm-luxe:storefront-home:v1';
let client = null;
let ready = false;
const memoryCache = new Map();
const rateLimitFallback = new Map();

function redisEnabled() {
  return Boolean(process.env.REDIS_URL);
}

async function connectCache() {
  if (!redisEnabled() || client) return ready;
  client = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 1500, reconnectStrategy: retries => Math.min(retries * 100, 2000) } });
  client.on('error', error => console.warn(`Redis cache unavailable: ${error.message}`));
  client.on('ready', () => { ready = true; });
  client.on('end', () => { ready = false; });
  try {
    await client.connect();
    ready = client.isReady;
  } catch (error) {
    ready = false;
    console.warn(`Redis cache disabled: ${error.message}`);
  }
  return ready;
}

async function getJson(key) {
  if (ready && client) {
    try {
      const value = await client.get(key);
      return value ? JSON.parse(value) : null;
    } catch (error) { console.warn(`Redis cache read failed: ${error.message}`); }
  }
  const cached = memoryCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) { memoryCache.delete(key); return null; }
  return cached.value;
}

async function setJson(key, value, seconds) {
  memoryCache.set(key, { value, expiresAt: Date.now() + seconds * 1000 });
  // Keep the in-process fallback bounded if additional cache keys are introduced.
  if (memoryCache.size > 100) memoryCache.delete(memoryCache.keys().next().value);
  if (!ready || !client) return;
  try { await client.set(key, JSON.stringify(value), { EX: seconds }); }
  catch (error) { console.warn(`Redis cache write failed: ${error.message}`); }
}

async function invalidateStorefrontCatalogue() {
  memoryCache.delete(STOREFRONT_CATALOGUE_KEY);
  memoryCache.delete(STOREFRONT_HOME_CATALOGUE_KEY);
  if (!ready || !client) return;
  try { await client.del([STOREFRONT_CATALOGUE_KEY, STOREFRONT_HOME_CATALOGUE_KEY]); }
  catch (error) { console.warn(`Redis cache invalidation failed: ${error.message}`); }
}

async function consumeRateLimit(key, windowSeconds) {
  const now = Date.now();
  const ttlMs = Math.max(1, Number(windowSeconds) || 60) * 1000;
  if (ready && client?.isReady) {
    try {
      const transaction = client.multi();
      transaction.incr(key);
      transaction.expire(key, Math.ceil(ttlMs / 1000));
      const result = await transaction.exec();
      return { count: Number(result?.[0] || 0), resetAt: now + ttlMs, shared: true };
    } catch (error) {
      console.warn(`Redis rate-limit operation failed; using process-local fallback: ${error.message}`);
    }
  }
  let entry = rateLimitFallback.get(key);
  if (!entry || entry.expiresAt <= now) entry = { count: 0, expiresAt: now + ttlMs };
  entry.count += 1;
  rateLimitFallback.set(key, entry);
  if (rateLimitFallback.size > 5000) {
    for (const [storedKey, stored] of rateLimitFallback) {
      if (stored.expiresAt <= now || rateLimitFallback.size > 4500) rateLimitFallback.delete(storedKey);
      if (rateLimitFallback.size <= 4500) break;
    }
  }
  return { count: entry.count, resetAt: entry.expiresAt, shared: false };
}

function isRedisReady() { return Boolean(ready && client?.isReady); }

async function closeCache() {
  if (client?.isOpen) await client.quit();
}

module.exports = { STOREFRONT_CATALOGUE_KEY, STOREFRONT_HOME_CATALOGUE_KEY, connectCache, getJson, setJson, invalidateStorefrontCatalogue, consumeRateLimit, isRedisReady, closeCache };
