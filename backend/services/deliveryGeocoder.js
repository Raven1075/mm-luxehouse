'use strict';

// Reverse geocoding is triggered only after a customer taps the GPS button.
// The public Nominatim service is deliberately rate-limited and cached. Set
// NOMINATIM_BASE_URL to switch providers without changing the checkout code.
const { publicLocation, matchFromList, inKenya } = require('./delivery');

const DEFAULT_BASE_URL = 'https://nominatim.openstreetmap.org';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_REQUEST_INTERVAL_MS = 1000;
const REQUEST_TIMEOUT_MS = 7000;
const cache = new Map();
const inFlight = new Map();
let requestQueue = Promise.resolve();
let lastRequestAt = 0;

const normalise = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function matchAddressFromList(address, refs, settings) {
  if (!address || typeof address !== 'object') return { status: 'outside_coverage' };
  const fields = [
    'neighbourhood', 'suburb', 'quarter', 'city_district', 'borough',
    'town', 'village', 'municipality', 'city', 'county'
  ];
  const locations = (refs || []).filter(location => location && location.active !== false);
  for (const field of fields) {
    const value = address[field];
    const needle = normalise(value);
    if (!needle) continue;
    const matches = locations.filter(location => {
      const aliases = [...(location.aliases || [])];
      if (location.slug === 'nairobi-cbd') aliases.push('Nairobi CBD', 'Nairobi Central', 'Central Business District', 'City Centre', 'City Center');
      return [location.name, ...aliases].some(name => normalise(name) === needle);
    });
    if (!matches.length) continue;
    const unique = [...new Map(matches.map(location => [location.slug, location])).values()];
    const fees = new Set(unique.map(location => `${location.deliveryType}:${location.fee == null ? 'pending' : location.fee}`));
    if (unique.length > 1 && fees.size > 1) {
      return { status: 'ambiguous', candidates: unique.slice(0, 4).map(location => publicLocation(location, settings)) };
    }
    const location = unique[0];
    return { status: 'matched', matchedBy: 'address', location: publicLocation(location, settings) };
  }
  return { status: 'outside_coverage' };
}

function cacheGet(key) {
  const item = cache.get(key);
  if (!item) return null;
  if (item.expiresAt <= Date.now()) { cache.delete(key); return null; }
  return item.value;
}

function cacheSet(key, value) {
  if (cache.size > 1000) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function reverseGeocode(latitude, longitude) {
  if (typeof fetch !== 'function') throw new Error('Server fetch is unavailable.');
  const key = `${Number(latitude).toFixed(4)},${Number(longitude).toFixed(4)}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  if (inFlight.has(key)) return inFlight.get(key);

  const task = requestQueue.then(async () => {
    const wait = MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    const base = String(process.env.NOMINATIM_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const url = new URL(`${base}/reverse`);
    url.search = new URLSearchParams({ lat: String(latitude), lon: String(longitude), format: 'jsonv2', addressdetails: '1', zoom: '16', 'accept-language': 'en' }).toString();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': process.env.NOMINATIM_USER_AGENT || 'MMLuxeHouseCheckout/1.0 (+https://mm-luxehouse-1.onrender.com)',
          Referer: process.env.NOMINATIM_REFERER || 'https://mm-luxehouse-1.onrender.com/'
        }
      });
      if (!response.ok) throw new Error(`Reverse geocoding returned HTTP ${response.status}.`);
      const result = await response.json();
      const address = result && result.address && typeof result.address === 'object' ? result.address : null;
      if (!address) throw new Error('Reverse geocoding returned no address.');
      cacheSet(key, address);
      return address;
    } finally { clearTimeout(timeout); }
  });
  requestQueue = task.catch(() => undefined);
  inFlight.set(key, task);
  try { return await task; }
  finally { inFlight.delete(key); }
}


async function matchGpsToDeliveryArea({ latitude, longitude, accuracy, locations, settings, geocode = reverseGeocode }) {
  const lat = Number(latitude), lng = Number(longitude);
  const gpsAccuracy = accuracy === undefined ? NaN : Number(accuracy);
  if (!settings.gpsMatchingEnabled) return { status: 'unavailable' };
  if (![lat, lng].every(Number.isFinite) || !inKenya(lat, lng)) return { status: 'invalid' };
  if (Number.isFinite(gpsAccuracy) && gpsAccuracy > settings.gpsMaxAccuracyM) return { status: 'inaccurate', accuracy: gpsAccuracy };

  try {
    const address = await geocode(lat, lng);
    const result = matchAddressFromList(address, locations, settings);
    if (result.status === 'matched' || result.status === 'ambiguous') return result;
  } catch (error) {
    // Reverse geocoding is a convenience, never a checkout dependency.
    console.warn(`[delivery gps] Reverse geocoding unavailable: ${error.message}`);
  }
  return matchFromList(lat, lng, gpsAccuracy, (locations || []).filter(location => location.coordinatesVerified), settings);
}

module.exports = { matchAddressFromList, reverseGeocode, normalise, matchGpsToDeliveryArea };
