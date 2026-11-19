const { createClient } = require('redis');

const STOREFRONT_CATALOGUE_KEY = 'mm-luxe:storefront-catalogue:v1';
let client = null;
let ready = false;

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
  if (!ready || !client) return null;
  try {
    const value = await client.get(key);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    console.warn(`Redis cache read failed: ${error.message}`);
    return null;
  }
}

async function setJson(key, value, seconds) {
  if (!ready || !client) return;
  try { await client.set(key, JSON.stringify(value), { EX: seconds }); }
  catch (error) { console.warn(`Redis cache write failed: ${error.message}`); }
}

async function invalidateStorefrontCatalogue() {
  if (!ready || !client) return;
  try { await client.del(STOREFRONT_CATALOGUE_KEY); }
  catch (error) { console.warn(`Redis cache invalidation failed: ${error.message}`); }
}

async function closeCache() {
  if (client?.isOpen) await client.quit();
}

module.exports = { STOREFRONT_CATALOGUE_KEY, connectCache, getJson, setJson, invalidateStorefrontCatalogue, closeCache };
