// Builds and prices an order entirely on the server from the product catalogue and delivery configuration.
// Nothing the browser sends about prices or fees is trusted; expectedTotal is only used to detect stale pages.
const { allowedPayments, inKenya } = require('./delivery');

const clean = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanMultiline = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, '').trim().slice(0, max) : '');

function normalisePhone(value) {
  const digits = String(value || '').replace(/[\s\-().]/g, '');
  const match = digits.match(/^(?:\+?254|0)([17]\d{8})$/);
  return match ? `+254${match[1]}` : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function buildOrder(body, ctx) {
  const { catalogue, locations, gpsMatch } = ctx;          // locations: Map slug -> public location (active only)
  const errors = {};
  const b = body && typeof body === 'object' ? body : {};

  // The Place Order action records the customer's explicit acceptance of the linked legal terms.
  if (b.termsAccepted !== true) errors.termsAccepted = 'Place the order to confirm acceptance of the Terms & Conditions.';

  // Customer
  const name = clean(b.customer && b.customer.name, 80);
  const phone = normalisePhone(b.customer && b.customer.phone);
  const email = clean(b.customer && b.customer.email, 120);
  if (name.length < 2) errors.name = 'Enter your full name.';
  if (!phone) errors.phone = 'Enter a valid Kenyan phone number, for example 0712 345 678.';
  if (email && !EMAIL.test(email)) errors.email = 'Enter a valid email address or leave it blank.';

  // Items, priced from the catalogue
  const lines = new Map();
  const rawItems = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
  rawItems.forEach(item => {
    const product = catalogue.getProductById(item && item.id);
    const qty = Number(item && item.qty);
    if (!product || !product.available) { errors.items = 'An item in your bag is no longer available.'; return; }
    const colors = Array.isArray(product.colors) && product.colors.length ? product.colors : ['Default'];
    // Older catalogue payloads predate the toggle and retain their historical
    // selectable options; only an explicit false switches a product to base price.
    const legacyVariants = Array.isArray(product.variants) && product.variants.length ? product.variants : (Array.isArray(product.models) ? product.models.map(name => ({ name, regularPrice: product.regularPrice ?? product.price, salePrice: product.salePrice ?? product.price })) : []);
    const isSneaker = /sneakers?/i.test(String(product.category || ''));
    const usesVariations = isSneaker || product.variationsEnabled === true || (product.variationsEnabled !== false && legacyVariants.length > 0);
    const variants = usesVariations ? legacyVariants : [];
    const color = clean(item.color, 40) || colors[0];
    const variantName = clean(item.variant, 80) || clean(item.model, 80);
    const variant = variants.find(option => option.name === variantName);
    if (!colors.includes(color) || (usesVariations && (!variants.length || !variant)) || (!usesVariations && variantName) || !Number.isInteger(qty) || qty < 1 || qty > 20) {
      errors.items = `Check the options or quantity for ${product.name}.`; return;
    }
    const regularPrice = Number(variant?.regularPrice ?? product.regularPrice ?? product.price);
    // salePrice is the sole price used to create an order. `price` is only a
    // backwards-compatible public alias for salePrice and is never trusted from
    // the request body.
    const unitPrice = Number(variant ? (variant.salePrice ?? variant.price) : (product.salePrice ?? product.price));
    if (!Number.isFinite(unitPrice) || !Number.isFinite(regularPrice) || unitPrice < 0 || unitPrice > regularPrice) {
      errors.items = `The price for ${product.name} is invalid. Please contact the shop.`; return;
    }
    const key = `${product.id}|${color}|${variantName}`;
    const line = lines.get(key) || { productId: product.id, name: product.name, category: product.category, color, variant: variantName || 'Standard', unitPrice, qty: 0 };
    line.qty = Math.min(20, line.qty + qty);
    lines.set(key, line);
  });
  const items = [...lines.values()].map(line => ({ ...line, lineTotal: line.unitPrice * line.qty }));
  if (!items.length && !errors.items) errors.items = 'Your bag is empty.';
  const subtotal = items.reduce((sum, line) => sum + line.lineTotal, 0);

  // Delivery
  const d = b.delivery && typeof b.delivery === 'object' ? b.delivery : {};
  const estate = clean(d.estate, 80);
  const street = clean(d.street, 120);
  const landmark = clean(d.landmark, 120);
  const instructions = cleanMultiline(d.instructions, 300);

  const slug = clean(d.locationId, 80);
  const location = slug ? locations.get(slug) || null : null;
  if (slug && !location) errors.location = 'That delivery location is no longer available. Please choose another.';

  const lat = Number(d.gps && d.gps.latitude), lng = Number(d.gps && d.gps.longitude), accuracy = Number(d.gps && d.gps.accuracy);
  const gps = d.gps && Number.isFinite(lat) && Number.isFinite(lng) && inKenya(lat, lng)
    ? { latitude: +lat.toFixed(6), longitude: +lng.toFixed(6), ...(Number.isFinite(accuracy) ? { accuracy: Math.round(accuracy) } : {}) } : undefined;

  let source = location ? 'search' : 'manual';
  if (location && d.source === 'gps' && gps && gpsMatch) {
    const confirmed = (gpsMatch.status === 'matched' && gpsMatch.location.slug === location.slug)
      || (gpsMatch.status === 'ambiguous' && gpsMatch.candidates.some(c => c.slug === location.slug));
    if (confirmed) source = 'gps';                      // otherwise the customer corrected the detected area
  }

  const method = location ? location.deliveryType : 'manual_review';
  const fee = location ? location.fee : null;
  const feePending = fee === null;
  const deliveryFee = feePending ? 0 : fee;

  // Payment rules follow the delivery method
  const allowed = allowedPayments(location);
  const paymentMethod = b.paymentMethod;
  if (!allowed.includes(paymentMethod)) {
    errors.payment = paymentMethod === 'pod'
      ? 'Payment on delivery isn’t available for this destination. Please pay online by M-Pesa.'
      : 'Choose a payment method.';
  }
  if (paymentMethod === 'paystack' && feePending) {
    errors.payment = 'Choose a listed delivery area so we can confirm the full delivery fee before requesting payment.';
  }

  if (Object.keys(errors).length) return { errors };

  const total = subtotal + deliveryFee;
  if (paymentMethod === 'paystack' && total < 3) errors.payment = 'Paystack M-Pesa payments must be at least KSh 3.';
  if (paymentMethod === 'paystack' && total > 150000) errors.payment = 'Paystack M-Pesa payments cannot exceed KSh 150,000 per transaction.';
  if (Object.keys(errors).length) return { errors };
  const expected = Number(b.expectedTotal);
  if (b.expectedTotal !== undefined && Number.isFinite(expected) && expected !== total) {
    return { priceChanged: true, quote: { subtotal, deliveryFee, feePending, total } };
  }

  return {
    draft: {
      customer: { name, phone, email },
      items, subtotal,
      delivery: {
        method, locationSlug: location && location.slug, locationName: location ? location.name : undefined,
        zone: location ? location.zone : undefined, region: location ? location.region : undefined,
        fee: deliveryFee, feePending, source, estate, street, landmark, instructions, gps
      },
      total,
      legalAcceptance: { termsVersion: '2026-11-19', privacyVersion: '2026-11-19', acceptedAt: new Date() },
      payment: { method: paymentMethod, status: paymentMethod === 'pod' ? 'pay_on_delivery' : feePending ? 'awaiting_delivery_confirmation' : 'pending', currency: 'KES' }
    }
  };
}

module.exports = { buildOrder, normalisePhone, clean };
