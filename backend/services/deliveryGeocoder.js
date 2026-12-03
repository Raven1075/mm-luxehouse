'use strict';

// Reverse geocoding is triggered only after a customer taps the GPS button.
// The public Nominatim service is deliberately rate-limited and cached. Set
// NOMINATIM_BASE_URL to switch providers without changing the checkout code.
const { publicLocation, matchFromList, inKenya, haversineKm } = require('./delivery');

const DEFAULT_BASE_URL = 'https://nominatim.openstreetmap.org';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_REQUEST_INTERVAL_MS = 1000;
const REQUEST_TIMEOUT_MS = 7000;
const cache = new Map();
const inFlight = new Map();
let requestQueue = Promise.resolve();
let lastRequestAt = 0;

const normalise = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const ADDRESS_FIELDS = [
  'neighbourhood', 'suburb', 'quarter', 'city_district', 'borough',
  'residential', 'hamlet', 'village', 'town', 'municipality', 'city', 'county'
];
const SPECIFIC_ADDRESS_FIELDS = [
  'neighbourhood', 'suburb', 'quarter', 'city_district', 'borough',
  'residential', 'hamlet', 'village', 'town', 'municipality',
  'road', 'pedestrian', 'footway', '__osmName'
];
const GENERIC_ADDRESS_VALUES = new Set(['kenya', 'nairobi', 'nairobi county', 'kenya county']);

function editSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 4 || b.length < 4) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

function locationNames(location) {
  const names = [location.name, ...(location.aliases || [])];
  if (location.slug === 'nairobi-cbd') names.push('Nairobi CBD', 'Nairobi Central', 'Central Business District', 'City Centre', 'City Center');
  return [...new Set(names.map(normalise).filter(Boolean))];
}

function matchAddressFromList(address, refs, settings) {
  if (!address || typeof address !== 'object') return { status: 'outside_coverage' };
  const locations = (refs || []).filter(location => location && location.active !== false);

  // First preserve exact address matching. The more specific OSM fields are
  // evaluated before city/county so a broad city label cannot override a suburb.
  for (const field of ADDRESS_FIELDS) {
    const needle = normalise(address[field]);
    if (!needle || GENERIC_ADDRESS_VALUES.has(needle)) continue;
    const matches = locations.filter(location => locationNames(location).includes(needle));
    if (!matches.length) continue;
    const unique = [...new Map(matches.map(location => [location.slug, location])).values()];
    const fees = new Set(unique.map(location => `${location.deliveryType}:${location.fee == null ? 'pending' : location.fee}`));
    if (unique.length > 1 && fees.size > 1) {
      return { status: 'ambiguous', matchedBy: 'address', candidates: unique.slice(0, 4).map(location => publicLocation(location, settings)) };
    }
    return { status: 'matched', matchedBy: 'address', location: publicLocation(unique[0], settings) };
  }

  // OSM often returns labels such as "Kilimani Ward" or "Kasarani Sub-County"
  // rather than the shorter delivery-area name. Offer close, user-confirmed
  // candidates instead of rejecting the GPS result or silently assigning a fee.
  const localityValues = SPECIFIC_ADDRESS_FIELDS
    .map(field => ({ field, value: normalise(address[field]) }))
    .filter(item => item.value && !GENERIC_ADDRESS_VALUES.has(item.value));
  // A full OSM display_name is a comma-separated address path. Compare its
  // individual components, not the entire path, so 'Kilimani' can be found
  // inside 'Kilimani, Nairobi, Kenya' without treating 'Nairobi' as a locality.
  const displayParts = String(address.__osmDisplayName || '')
    .split(',').map(part => normalise(part))
    .filter(value => value && !GENERIC_ADDRESS_VALUES.has(value));
  for (const value of displayParts) localityValues.push({ field: '__osmDisplayNamePart', value });
  const ranked = [];
  for (const location of locations) {
    let best = 0;
    for (const candidateName of locationNames(location)) {
      for (const { value } of localityValues) {
        let score = 0;
        if (value === candidateName) score = 1;
        else if (value.includes(candidateName) || candidateName.includes(value)) {
          const shorter = Math.min(value.length, candidateName.length);
          const longer = Math.max(value.length, candidateName.length);
          score = shorter >= 4 && shorter / longer >= 0.45 ? 0.94 : 0;
        } else {
          score = editSimilarity(value, candidateName);
        }
        if (score > best) best = score;
      }
    }
    if (best >= 0.78) ranked.push({ location, score: best });
  }
  ranked.sort((a, b) => b.score - a.score || a.location.name.localeCompare(b.location.name));
  const top = ranked.slice(0, 4);
  if (top.length) {
    return {
      status: 'ambiguous',
      matchedBy: 'address_suggestions',
      candidates: top.map(({ location }) => publicLocation(location, settings))
    };
  }
  return { status: 'outside_coverage' };
}

function suggestNearbyCoordinates(lat, lng, locations, settings, maxDistanceKm = 15) {
  const nearby = (locations || [])
    .filter(location => location && location.active !== false && location.coordinatesVerified
      && Number.isFinite(location.latitude) && Number.isFinite(location.longitude))
    .map(location => ({ location, distanceKm: haversineKm(lat, lng, Number(location.latitude), Number(location.longitude)) }))
    .filter(item => item.distanceKm <= maxDistanceKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 4);
  if (!nearby.length) return null;
  return {
    status: 'ambiguous',
    matchedBy: 'nearby_coordinates',
    candidates: nearby.map(({ location, distanceKm }) => ({
      ...publicLocation(location, settings), distanceKm: +distanceKm.toFixed(2)
    }))
  };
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
    url.search = new URLSearchParams({ lat: String(latitude), lon: String(longitude), format: 'jsonv2', addressdetails: '1', zoom: '18', 'accept-language': 'en' }).toString();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': process.env.NOMINATIM_USER_AGENT || 'MMLuxeHouseCheckout/1.0 (+https://mmluxe.co.ke)',
          Referer: process.env.NOMINATIM_REFERER || 'https://mmluxe.co.ke/'
        }
      });
      if (!response.ok) throw new Error(`Reverse geocoding returned HTTP ${response.status}.`);
      const result = await response.json();
      const address = result && result.address && typeof result.address === 'object' ? result.address : null;
      if (!address) throw new Error('Reverse geocoding returned no address.');
      // Preserve OSM's place label and full display path. Some Kenyan map records
      // put the estate/suburb in these fields rather than address.neighbourhood.
      const enrichedAddress = { ...address, __osmName: result.name || '', __osmDisplayName: result.display_name || '' };
      cacheSet(key, enrichedAddress);
      return enrichedAddress;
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

  let addressSuggestions = null;
  try {
    const address = await geocode(lat, lng);
    const result = matchAddressFromList(address, locations, settings);
    if (result.status === 'matched') return result;
    if (result.status === 'ambiguous') addressSuggestions = result;
  } catch (error) {
    // Reverse geocoding is a convenience, never a checkout dependency.
    console.warn(`[delivery gps] Reverse geocoding unavailable: ${error.message}`);
  }

  // Prefer an actual coordinate match. If the point is outside the strict
  // auto-match radius, still show nearby verified delivery areas for the
  // customer to confirm manually; never auto-assign a guessed fee.
  const verified = (locations || []).filter(location => location.coordinatesVerified);
  const coordinateResult = matchFromList(lat, lng, gpsAccuracy, verified, settings);
  if (coordinateResult.status === 'matched' || coordinateResult.status === 'ambiguous') return coordinateResult;
  if (addressSuggestions) return addressSuggestions;
  const nearby = suggestNearbyCoordinates(lat, lng, verified, settings);
  if (nearby) return nearby;
  return coordinateResult;
}

module.exports = { matchAddressFromList, reverseGeocode, normalise, matchGpsToDeliveryArea, suggestNearbyCoordinates };
