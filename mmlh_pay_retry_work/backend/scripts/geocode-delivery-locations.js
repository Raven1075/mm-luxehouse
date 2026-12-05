'use strict';

/*
 * One-time helper to populate reference points for active Nairobi direct-delivery
 * areas in MongoDB. Nominatim is queried sequentially (at least 1.1s apart).
 * These are place reference points, NOT legal delivery-boundary polygons.
 * They are used for conservative nearby suggestions; customer confirmation is
 * still required for suggestions. Run with --apply to write to MongoDB.
 *
 * Required env: MONGODB_URI (or MONGO_URI)
 * Optional env: NOMINATIM_USER_AGENT, NOMINATIM_BASE_URL
 * Usage: node scripts/geocode-delivery-locations.js --apply
 */
const mongoose = require('mongoose');
const DeliveryLocation = require('../models/DeliveryLocation');

const BASE = String(process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
const USER_AGENT = process.env.NOMINATIM_USER_AGENT || 'MMLuxeHouseDeliveryAreaSetup/1.0 (https://mmluxe.co.ke)';
const APPLY = process.argv.includes('--apply');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const norm = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const inKenya = (lat, lon) => lat >= -4.8 && lat <= 5.6 && lon >= 33.5 && lon <= 42;

function candidateScore(result, location) {
  const targets = [location.name, ...(location.aliases || [])].map(norm).filter(Boolean);
  const address = result.address || {};
  const values = [...Object.values(address), ...(String(result.display_name || '').split(','))].map(norm).filter(Boolean);
  let score = 0;
  for (const target of targets) {
    for (const value of values) {
      if (value === target) score = Math.max(score, 100);
      else if (value.includes(target) || target.includes(value)) {
        const ratio = Math.min(value.length, target.length) / Math.max(value.length, target.length);
        if (ratio >= 0.65) score = Math.max(score, 85);
      }
    }
  }
  // Do not accept broad city/county matches for a neighbourhood request.
  const broad = new Set(['nairobi', 'nairobi county', 'kenya', 'kiambu', 'kiambu county']);
  if (score < 85 || targets.every(t => broad.has(t))) return 0;
  return score;
}

async function geocode(location) {
  const query = `${location.name}, ${location.region || 'Nairobi'}, Kenya`;
  const url = new URL(`${BASE}/search`);
  url.search = new URLSearchParams({ q: query, format: 'jsonv2', addressdetails: '1', limit: '5', countrycodes: 'ke', 'accept-language': 'en' }).toString();
  const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, Referer: 'https://mmluxe.co.ke/' } });
  if (!response.ok) throw new Error(`Nominatim HTTP ${response.status}`);
  const results = await response.json();
  const ranked = (Array.isArray(results) ? results : []).map(result => ({ result, score: candidateScore(result, location) }))
    .filter(item => item.score >= 85)
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return null;
  const best = ranked[0].result;
  const latitude = Number(best.lat), longitude = Number(best.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !inKenya(latitude, longitude)) return null;
  // If the top two results are equally plausible but far apart, do not guess.
  if (ranked.length > 1 && ranked[1].score === ranked[0].score) {
    const lat2 = Number(ranked[1].result.lat), lon2 = Number(ranked[1].result.lon);
    if (Number.isFinite(lat2) && Number.isFinite(lon2) && Math.abs(latitude - lat2) + Math.abs(longitude - lon2) > 0.02) return null;
  }
  return { latitude, longitude, label: best.display_name || best.name || query, osmType: best.type || '' };
}

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error('Set MONGODB_URI (or MONGO_URI) before running this script.');
  await mongoose.connect(uri);
  try {
    const locations = await DeliveryLocation.find({ active: true, deliveryType: 'nairobi_direct', coordinatesVerified: { $ne: true } }).sort({ name: 1 }).lean();
    let matched = 0, skipped = 0;
    console.log(`${APPLY ? 'APPLY' : 'DRY RUN'}: processing ${locations.length} active Nairobi direct-delivery areas.`);
    for (let i = 0; i < locations.length; i += 1) {
      const location = locations[i];
      try {
        const point = await geocode(location);
        if (!point) {
          skipped += 1;
          console.log(`SKIP  ${location.name} — no unambiguous Kenya place result`);
        } else {
          matched += 1;
          console.log(`FOUND ${location.name} => ${point.latitude}, ${point.longitude} (${point.label})`);
          if (APPLY) {
            await DeliveryLocation.updateOne({ _id: location._id }, { $set: {
              latitude: point.latitude,
              longitude: point.longitude,
              coordinatesVerified: true,
              // A place centroid is a conservative reference point, not a boundary.
              radiusKm: 0.75
            } });
          }
        }
      } catch (error) {
        skipped += 1;
        console.log(`SKIP  ${location.name} — ${error.message}`);
      }
      if (i < locations.length - 1) await sleep(1100);
    }
    console.log(`\nFinished. Geocoded: ${matched}; skipped for manual review: ${skipped}.`);
    if (!APPLY) console.log('No database changes made. Re-run with --apply to save the unambiguous results.');
    else console.log('Saved reference points with 0.75 km strict auto-match radii. Nearby suggestions remain customer-confirmed.');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
