'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { records } = require('../data/deliveryLocations');
const { DEFAULT_SETTINGS } = require('../services/delivery');
const { matchGpsToDeliveryArea } = require('../services/deliveryGeocoder');
const { matchAddressFromList, normalise } = require('../services/deliveryGeocoder');

test('normalisation handles case, punctuation and accents', () => {
  assert.equal(normalise('Lang’ata'), 'langata');
  assert.equal(normalise('  KILIMANI  '), 'kilimani');
});


test('common Nairobi CBD labels map to the approved CBD delivery area', () => {
  const result = matchAddressFromList({ neighbourhood: 'Central Business District', city: 'Nairobi' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'matched');
  assert.equal(result.location.slug, 'nairobi-cbd');
  assert.equal(result.location.fee, 0);
});

test('Langata reverse-geocoder spelling matches the Lang’ata delivery area', () => {
  const result = matchAddressFromList({ suburb: 'Langata', city: 'Nairobi' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'matched');
  assert.equal(result.location.slug, 'langata');
});

test('reverse-geocoded neighbourhoods match delivery areas without configured coordinates', () => {
  const result = matchAddressFromList({ neighbourhood: 'Kilimani', city: 'Nairobi', country: 'Kenya' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'matched');
  assert.equal(result.location.slug, 'kilimani');
  assert.equal(result.location.fee, 300);
  assert.equal(result.matchedBy, 'address');
});

test('reverse-geocoded specific neighbourhood wins over a broad city name', () => {
  const result = matchAddressFromList({ suburb: 'Lavington', city: 'Nairobi', country: 'Kenya' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'matched');
  assert.equal(result.location.slug, 'lavington');
  assert.equal(result.location.fee, 400);
});

test('OSM display-name components can surface a known nearby estate when locality fields are incomplete', () => {
  const result = matchAddressFromList({ road: 'Argwings Kodhek Road', __osmDisplayName: 'Kilimani, Nairobi, Kenya', city: 'Nairobi' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.matchedBy, 'address_suggestions');
  assert.ok(result.candidates.some(location => location.slug === 'kilimani'));
});

test('reverse geocoding never guesses an unlisted area', () => {
  const result = matchAddressFromList({ neighbourhood: 'Unlisted Estate', city: 'Nairobi' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'outside_coverage');
});

test('reverse-geocoded parcel towns receive the configured courier fee', () => {
  const result = matchAddressFromList({ city: 'Mombasa', country: 'Kenya' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'matched');
  assert.equal(result.location.slug, 'mombasa');
  assert.equal(result.location.fee, 300);
  assert.equal(result.location.deliveryType, 'parcel');
});


test('reverse geocoder sends an identified, rate-limited provider request and caches the result', async () => {
  const { reverseGeocode } = require('../services/deliveryGeocoder');
  const oldFetch = global.fetch;
  const oldBase = process.env.NOMINATIM_BASE_URL;
  const oldAgent = process.env.NOMINATIM_USER_AGENT;
  let calls = 0;
  try {
    process.env.NOMINATIM_BASE_URL = 'https://geocoder.example.test';
    process.env.NOMINATIM_USER_AGENT = 'MMLuxeHouseTest/1.0';
    global.fetch = async (url, options) => {
      calls += 1;
      assert.match(String(url), /reverse\?/);
      assert.match(String(url), /zoom=18/);
      assert.equal(options.headers['User-Agent'], 'MMLuxeHouseTest/1.0');
      return { ok: true, json: async () => ({ address: { neighbourhood: 'Kilimani' } }) };
    };
    const first = await reverseGeocode(-1.290012, 36.785012);
    const second = await reverseGeocode(-1.290013, 36.785013);
    assert.equal(first.neighbourhood, 'Kilimani');
    assert.equal(second.neighbourhood, 'Kilimani');
    assert.equal(calls, 1);
  } finally {
    global.fetch = oldFetch;
    if (oldBase === undefined) delete process.env.NOMINATIM_BASE_URL; else process.env.NOMINATIM_BASE_URL = oldBase;
    if (oldAgent === undefined) delete process.env.NOMINATIM_USER_AGENT; else process.env.NOMINATIM_USER_AGENT = oldAgent;
  }
});


test('checkout order verification uses the same reverse-geocoded area match', async () => {
  const result = await matchGpsToDeliveryArea({
    latitude: -1.29, longitude: 36.785, accuracy: 25, locations: records, settings: DEFAULT_SETTINGS,
    geocode: async () => ({ neighbourhood: 'Kilimani', city: 'Nairobi' })
  });
  assert.equal(result.status, 'matched');
  assert.equal(result.location.slug, 'kilimani');
});

test('manual coordinate fallback is used if reverse geocoding cannot identify an area', async () => {
  const result = await matchGpsToDeliveryArea({
    latitude: -1.29, longitude: 36.785, accuracy: 25, locations: records, settings: DEFAULT_SETTINGS,
    geocode: async () => ({ neighbourhood: 'Unlisted Estate', city: 'Nairobi' })
  });
  assert.equal(result.status, 'outside_coverage');
});

test('disabled GPS matching never calls the geocoder', async () => {
  let called = false;
  const result = await matchGpsToDeliveryArea({
    latitude: -1.29, longitude: 36.785, accuracy: 25, locations: records,
    settings: { ...DEFAULT_SETTINGS, gpsMatchingEnabled: false },
    geocode: async () => { called = true; return { neighbourhood: 'Kilimani' }; }
  });
  assert.equal(result.status, 'unavailable');
  assert.equal(called, false);
});

test('OSM administrative suffixes return selectable delivery-area suggestions instead of no match', () => {
  const result = matchAddressFromList({ neighbourhood: 'Kilimani Ward', city: 'Nairobi', country: 'Kenya' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.matchedBy, 'address_suggestions');
  assert.ok(result.candidates.some(location => location.slug === 'kilimani'));
});

test('address matching ignores broad Nairobi labels rather than treating them as a neighbourhood', () => {
  const result = matchAddressFromList({ city: 'Nairobi', county: 'Nairobi County', country: 'Kenya' }, records, DEFAULT_SETTINGS);
  assert.equal(result.status, 'outside_coverage');
});

test('GPS offers nearby verified delivery areas when the point is outside strict auto-match radius', async () => {
  const locations = records.map(location => ({ ...location }));
  const kilimani = locations.find(location => location.slug === 'kilimani');
  kilimani.latitude = -1.2921;
  kilimani.longitude = 36.7870;
  kilimani.coordinatesVerified = true;
  kilimani.radiusKm = 1;
  const result = await matchGpsToDeliveryArea({
    latitude: -1.31, longitude: 36.787, accuracy: 25, locations,
    settings: DEFAULT_SETTINGS,
    geocode: async () => ({ neighbourhood: 'Unlisted Estate', city: 'Nairobi' })
  });
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.matchedBy, 'nearby_coordinates');
  assert.equal(result.candidates[0].slug, 'kilimani');
});
