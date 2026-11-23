// Pure delivery helpers (no database access) so they can be tested in isolation.
const DEFAULT_SETTINGS = { parcelFee: 300, gpsMatchingEnabled: false, gpsMaxAccuracyM: 1500, gpsDefaultRadiusKm: 3 };
const AMBIGUITY_KM = 0.75; // candidates this close in distance, with different fees, are never auto-picked

function resolveFee(loc, settings = DEFAULT_SETTINGS) {
  if (loc.deliveryType === 'manual_review') return null;            // never auto-assign a fee
  if (typeof loc.fee === 'number') return loc.fee;
  if (loc.deliveryType === 'parcel' && typeof settings.parcelFee === 'number') return settings.parcelFee;
  return null;                                                       // to be confirmed
}

function publicLocation(loc, settings) {
  return {
    slug: loc.slug, name: loc.name, aliases: loc.aliases || [], region: loc.region || '',
    zone: loc.zone, deliveryType: loc.deliveryType, fee: resolveFee(loc, settings),
    paymentOnDelivery: loc.deliveryType === 'nairobi_direct' && !!loc.paymentOnDelivery
  };
}

// Payment methods allowed for a (public) location. No location = delivery unconfirmed = M-Pesa only.
function allowedPayments(loc) {
  const methods = loc && typeof loc.fee === 'number' ? ['mpesa', 'paystack'] : ['mpesa'];
  if (loc && loc.deliveryType === 'nairobi_direct' && loc.paymentOnDelivery) methods.unshift('pod');
  return methods;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = d => d * Math.PI / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const inKenya = (lat, lng) => lat >= -4.8 && lat <= 5.6 && lng >= 33.5 && lng <= 42;

// refs: active location documents. Only verified coordinates take part in matching.
function matchFromList(lat, lng, accuracy, refs, settings = DEFAULT_SETTINGS) {
  if (!settings.gpsMatchingEnabled) return { status: 'unavailable' };
  if (![lat, lng].every(Number.isFinite) || !inKenya(lat, lng)) return { status: 'invalid' };
  if (Number.isFinite(accuracy) && accuracy > settings.gpsMaxAccuracyM) return { status: 'inaccurate', accuracy };
  const inRange = refs
    .filter(l => l.active && l.coordinatesVerified && Number.isFinite(l.latitude) && Number.isFinite(l.longitude))
    .map(l => ({ l, km: haversineKm(lat, lng, l.latitude, l.longitude) }))
    .filter(x => x.km <= (x.l.radiusKm || settings.gpsDefaultRadiusKm))
    .sort((a, b) => a.km - b.km);
  if (!inRange.length) return { status: 'outside_coverage' };
  const best = inRange[0];
  const rivals = inRange.slice(1).filter(x => x.km - best.km < AMBIGUITY_KM && (resolveFee(x.l, settings) !== resolveFee(best.l, settings) || x.l.deliveryType !== best.l.deliveryType));
  if (rivals.length) {
    return { status: 'ambiguous', candidates: [best, ...rivals].slice(0, 4).map(x => ({ ...publicLocation(x.l, settings), distanceKm: +x.km.toFixed(2) })) };
  }
  return { status: 'matched', location: publicLocation(best.l, settings), distanceKm: +best.km.toFixed(2) };
}

module.exports = { DEFAULT_SETTINGS, resolveFee, publicLocation, allowedPayments, haversineKm, matchFromList, inKenya };
