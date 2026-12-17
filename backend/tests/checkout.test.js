const test = require('node:test');
const assert = require('node:assert');
const { records } = require('../data/deliveryLocations');
const { resolveFee, publicLocation, allowedPayments, matchFromList, DEFAULT_SETTINGS } = require('../services/delivery');
const { buildOrder, normalisePhone } = require('../services/orderBuilder');
const catalogue = require('../../frontend/js/products.js');

const by = name => records.find(r => r.name === name);
const settings = { ...DEFAULT_SETTINGS };
const locations = new Map(records.map(r => [r.slug, publicLocation(r, settings)]));

test('slugs are unique and every record is active with no unverified coordinates', () => {
  assert.strictEqual(new Set(records.map(r => r.slug)).size, records.length);
  assert.ok(records.every(r => r.active && r.latitude === null && r.longitude === null && !r.coordinatesVerified));
});


test('zone fees follow the approved list', () => {
  const expect = { 'Nairobi CBD': 0, 'KICC': 0, 'Muthurwa': 0, 'Gikomba': 200, 'Ngara': 250, 'Kilimani': 300, 'Ruaraka environs': 300, 'Kasarani': 300, 'Makongeni, Nairobi': 300,
    'Lavington': 400, 'Kahawa Wendani': 400, 'Ngando': 400, 'Kiambu Road (nearer sections)': 400, 'Karen': 500, 'Ruaka': 500, 'Waithaka': 500, 'Mwiki, Kasarani': 500, 'Thika Town': 500,
    'Isinya': 500, 'Makongeni, Thika': 600, 'Limuru': 600, 'Tigoni': 600 };
  Object.entries(expect).forEach(([name, fee]) => assert.strictEqual(resolveFee(by(name), settings), fee, name));
  assert.strictEqual(by('Makongeni, Nairobi').slug === by('Makongeni, Thika').slug, false);
});

test('excluded places never get a Nairobi fee and cannot pay on delivery', () => {
  ['Gatundu', 'Mavoko', 'Ndenderu'].forEach(name => {
    const loc = locations.get(by(name).slug);
    assert.strictEqual(loc.fee, null); assert.strictEqual(loc.deliveryType, 'manual_review'); assert.deepStrictEqual(allowedPayments(loc), []);
  });
});

test('parcel destinations: 135 towns, courier only, M-Pesa in advance, KSh 300 courier fee', () => {
  const parcel = records.filter(r => r.zone === 'parcel');
  assert.strictEqual(parcel.length, 135);
  parcel.forEach(r => { assert.strictEqual(r.deliveryType, 'parcel'); assert.strictEqual(resolveFee(r, settings), 300); assert.deepStrictEqual(allowedPayments(publicLocation(r, settings)), ['paystack']); });
  assert.strictEqual(resolveFee(by('Mombasa'), { ...settings, parcelFee: 800 }), 800);
  assert.strictEqual(resolveFee(by('Mombasa'), { ...settings, parcelFee: null }), null);
});

test('Nairobi direct zones allow pay on delivery and M-Pesa', () => {
  assert.deepStrictEqual(allowedPayments(locations.get(by('Kilimani').slug)), ['pod', 'paystack']);
});

test('Paystack M-Pesa is offered only when the delivery fee is known', () => {
  const parcel = locations.get(by('Mombasa').slug);
  assert.deepStrictEqual(allowedPayments(parcel), ['paystack']);
  assert.ok(allowedPayments(locations.get(by('Kilimani').slug)).includes('paystack'));
  assert.deepStrictEqual(allowedPayments(null), []);
});

test('phone normalisation', () => {
  assert.strictEqual(normalisePhone('0712 345 678'), '+254712345678');
  assert.strictEqual(normalisePhone('+254 112 345 678'), '+254112345678');
  assert.strictEqual(normalisePhone('12345'), null);
});

test('alternate M-Pesa payment numbers use the same Kenyan phone validation', () => {
  assert.strictEqual(normalisePhone('0790 056 640'), '+254790056640');
  assert.strictEqual(normalisePhone('+254 790 056 640'), '+254790056640');
  assert.strictEqual(normalisePhone('0700 123'), null);
});

const base = (over = {}) => ({
  items: [{ id: 1, color: 'Rose Gold', model: '36 mm', qty: 2 }],
  customer: { name: 'Amina Wanjiru', phone: '0712345678', email: '' },
  delivery: { locationId: 'kilimani', source: 'search', estate: 'Kilimani', street: 'Argwings Kodhek Rd' },
  paymentMethod: 'pod', termsAccepted: true, ...over
});
const ctx = { catalogue, locations, gpsMatch: null };

test('new orders accept Paystack M-Pesa for a known delivery area', () => {
  const result = buildOrder(base({ paymentMethod: 'paystack' }), ctx);
  assert.ok(!result.errors, JSON.stringify(result.errors));
  assert.strictEqual(result.draft.payment.method, 'paystack');
  assert.strictEqual(result.draft.payment.status, 'pending');
  assert.strictEqual(result.draft.customer.email, '');
});

test('sale price is the server-side transaction price and discount is derived', () => {
  const { catalogueFromProducts } = require('../services/catalogue');
  const discounted = catalogueFromProducts([{ legacyId: 99, slug: 'offer', name: 'Offer', category: 'Perfumes', price: 5000, salePrice: 3500, available: true, image: 'https://example.com/offer.jpg' }]);
  const product = discounted.getProductById(99);
  assert.strictEqual(product.regularPrice, 5000);
  assert.strictEqual(product.salePrice, 3500);
  assert.strictEqual(product.discountPercentage, 30);
  const result = buildOrder(base({ items: [{ id: 99, color: 'Default', qty: 1 }], expectedTotal: 3800 }), { ...ctx, catalogue: discounted });
  assert.strictEqual(result.draft.subtotal, 3500);
  assert.strictEqual(result.draft.total, 3800);
});

test('an equal sale price is not presented as a discount', () => {
  const { catalogueFromProducts } = require('../services/catalogue');
  const product = catalogueFromProducts([{ legacyId: 98, slug: 'standard-price', name: 'Standard price', category: 'Perfumes', price: 2000, salePrice: 2000, available: true, image: 'https://example.com/price.jpg' }]).getProductById(98);
  assert.strictEqual(product.hasDiscount, false);
  assert.strictEqual(product.discountPercentage, 0);
  assert.strictEqual(product.salePrice, 2000);
});

test('order totals come from the catalogue and delivery config, not the client', () => {
  const body = base({ items: [{ id: 1, color: 'Rose Gold', model: '36 mm', qty: 2, price: 1, unitPrice: 1 }], total: 1, deliveryFee: 0, expectedTotal: 9300 });
  const { draft, errors } = buildOrder(body, ctx);
  assert.ok(!errors, JSON.stringify(errors));
  assert.strictEqual(draft.subtotal, 9000); assert.strictEqual(draft.delivery.fee, 300); assert.strictEqual(draft.total, 9300);
  assert.strictEqual(draft.payment.status, 'pay_on_delivery'); assert.strictEqual(draft.customer.phone, '+254712345678');
});

test('stale expected total returns the real quote', () => {
  const result = buildOrder(base({ expectedTotal: 9000 }), ctx);
  assert.ok(result.priceChanged); assert.strictEqual(result.quote.total, 9300);
});

test('pay on delivery is refused for parcel and for unmatched locations', () => {
  const parcel = buildOrder(base({ delivery: { locationId: 'mombasa', estate: 'Nyali', street: 'Links Rd' } }), ctx);
  assert.ok(parcel.errors && parcel.errors.payment);
  const manual = buildOrder(base({ delivery: { locationId: null, estate: 'Somewhere', street: 'Plot 4' } }), ctx);
  assert.ok(manual.errors && manual.errors.payment);
});

test('parcel order is charged the KSh 300 courier fee and needs advance M-Pesa', () => {
  const { draft } = buildOrder(base({ paymentMethod: 'paystack', delivery: { locationId: 'mombasa', estate: 'Nyali', street: 'Links Rd' } }), ctx);
  assert.strictEqual(draft.delivery.method, 'parcel'); assert.strictEqual(draft.delivery.feePending, false); assert.strictEqual(draft.delivery.fee, 300);
  assert.strictEqual(draft.total, 9300); assert.strictEqual(draft.payment.status, 'pending');
});

test('Paystack payment is blocked until an unlisted delivery fee is confirmed', () => {
  const result = buildOrder(base({ paymentMethod: 'paystack', delivery: { locationId: null, estate: 'Somewhere', street: 'Plot 4' } }), ctx);
  assert.ok(result.errors && result.errors.payment);
});

test('Paystack enforces the provider KES minimum and maximum transaction limits', () => {
  const fakeCatalogue = price => ({ getProductById: id => id === 97 ? { id: 97, name: 'Test item', category: 'Test', available: true, colors: ['Default'], variationsEnabled: false, price, salePrice: price } : null });
  const tooSmall = buildOrder(base({ items: [{ id: 97, color: 'Default', qty: 1 }], delivery: { locationId: 'nairobi-cbd', source: 'search' }, paymentMethod: 'paystack' }), { ...ctx, catalogue: fakeCatalogue(2) });
  assert.match(tooSmall.errors.payment, /at least KSh 3/);
  const tooLarge = buildOrder(base({ items: [{ id: 97, color: 'Default', qty: 1 }], delivery: { locationId: 'nairobi-cbd', source: 'search' }, paymentMethod: 'paystack' }), { ...ctx, catalogue: fakeCatalogue(150001) });
  assert.match(tooLarge.errors.payment, /cannot exceed KSh 150,000/);
});

test('bad input is rejected', () => {
  assert.ok(buildOrder(base({ customer: { name: 'A', phone: '123' } }), ctx).errors.phone);
  assert.ok(buildOrder(base({ items: [] }), ctx).errors.items);
  assert.ok(buildOrder(base({ items: [{ id: 12, color: 'Rose Gold', model: '36 mm', qty: 1 }] }), ctx).errors.items);   // unavailable product
  assert.ok(buildOrder(base({ items: [{ id: 1, color: 'Green', model: '36 mm', qty: 1 }] }), ctx).errors.items);
  assert.ok(buildOrder(base({ delivery: { locationId: 'nowhere', estate: 'x', street: 'y' } }), ctx).errors.location);
});

const verified = (name, lat, lng, extra = {}) => ({ ...by(name), latitude: lat, longitude: lng, coordinatesVerified: true, ...extra });
test('coordinate fallback remains off when GPS matching is disabled and uses verified coordinates only', () => {
  assert.strictEqual(matchFromList(-1.29, 36.79, 20, [], { ...settings, gpsMatchingEnabled: false }).status, 'unavailable');
  const on = { ...settings, gpsMatchingEnabled: true };
  assert.strictEqual(matchFromList(-1.29, 36.79, 20, records, on).status, 'outside_coverage');            // nothing verified
  const refs = [verified('Kilimani', -1.2900, 36.7850), verified('Lavington', -1.2830, 36.7700)];
  assert.strictEqual(matchFromList(-1.2902, 36.7852, 20, refs, on).location.name, 'Kilimani');
  assert.strictEqual(matchFromList(-1.2902, 36.7852, 5000, refs, on).status, 'inaccurate');
  assert.strictEqual(matchFromList(-1.50, 37.20, 20, refs, on).status, 'outside_coverage');
  assert.strictEqual(matchFromList(0, 0, 20, refs, on).status, 'invalid');
  const close = [verified('Kilimani', -1.2900, 36.7850), verified('Lavington', -1.2905, 36.7855)];       // different fees, almost the same spot
  assert.strictEqual(matchFromList(-1.2901, 36.7851, 20, close, on).status, 'ambiguous');
});

test('gps source is downgraded when the customer corrected the detected area', () => {
  const on = { ...settings, gpsMatchingEnabled: true };
  const refs = [verified('Kilimani', -1.2900, 36.7850)];
  const gpsMatch = matchFromList(-1.2900, 36.7850, 20, refs, on);
  const gps = { latitude: -1.29, longitude: 36.785, accuracy: 20 };
  const same = buildOrder(base({ delivery: { locationId: 'kilimani', source: 'gps', gps, estate: 'Kilimani', street: 'x' } }), { ...ctx, gpsMatch });
  assert.strictEqual(same.draft.delivery.source, 'gps'); assert.deepStrictEqual(same.draft.delivery.gps, { latitude: -1.29, longitude: 36.785, accuracy: 20 });
  const corrected = buildOrder(base({ delivery: { locationId: 'lavington', source: 'gps', gps, estate: 'Lavington', street: 'x' } }), { ...ctx, gpsMatch });
  assert.strictEqual(corrected.draft.delivery.source, 'search');
});

test('product collection classification uses category and product metadata', () => {
  assert.strictEqual(catalogue.productCollectionType({ category: 'Watches', gender: 'Men' }), 'timepieces');
  assert.strictEqual(catalogue.productCollectionType({ category: 'Beauty', productType: 'Eau de Parfum' }), 'scents');
  assert.strictEqual(catalogue.productCollectionType({ category: 'Accessories', productType: 'Leather wallet' }), '');
});

test('checkout requires explicit acceptance of legal terms', () => {
  const result = buildOrder(base({ termsAccepted: false }), ctx);
  assert.ok(result.errors && result.errors.termsAccepted);
});


test('variable product order uses the selected variant sale price', () => {
  const variableCatalogue = {
    getProductById: id => id === 77 ? { id: 77, name: 'Variable timepiece', category: 'Timepieces', available: true, colors: ['Silver'], variationsEnabled: true, price: 5000, salePrice: 4500, variants: [
      { name: '40 mm', regularPrice: 5000, salePrice: 4700 },
      { name: '44 mm', regularPrice: 6000, salePrice: 5500 }
    ] } : null
  };
  const result = buildOrder(base({ items: [{ id: 77, color: 'Silver', variant: '44 mm', qty: 2 }] }), { ...ctx, catalogue: variableCatalogue });
  assert.ok(result.draft, JSON.stringify(result.errors));
  assert.equal(result.draft.subtotal, 11000);
  assert.equal(result.draft.items[0].unitPrice, 5500);
});

test('variable product with missing or unknown selected option is rejected, not repriced at base price', () => {
  const variableCatalogue = {
    getProductById: id => id === 78 ? { id: 78, name: 'Variable fragrance', category: 'Scents', available: true, colors: ['Default'], variationsEnabled: true, price: 5000, salePrice: 4500, variants: [{ name: '100 ml', regularPrice: 5000, salePrice: 4800 }] } : null
  };
  const missing = buildOrder(base({ items: [{ id: 78, color: 'Default', qty: 1 }] }), { ...ctx, catalogue: variableCatalogue });
  const unknown = buildOrder(base({ items: [{ id: 78, color: 'Default', variant: '50 ml', qty: 1 }] }), { ...ctx, catalogue: variableCatalogue });
  assert.ok(missing.errors && missing.errors.items);
  assert.ok(unknown.errors && unknown.errors.items);
});


test('explicitly enabled but unconfigured variation product is rejected by the server', () => {
  const brokenCatalogue = {
    getProductById: id => id === 79 ? { id: 79, name: 'Broken options item', available: true, colors: ['Default'], variationsEnabled: true, price: 2500, salePrice: 2200, variants: [] } : null
  };
  const result = buildOrder(base({ items: [{ id: 79, color: 'Default', qty: 1 }] }), { ...ctx, catalogue: brokenCatalogue });
  assert.ok(result.errors && result.errors.items);
});

test('selected variant without its own price is rejected instead of using the product base price', () => {
  const brokenCatalogue = {
    getProductById: id => id === 80 ? { id: 80, name: 'Unpriced option item', available: true, colors: ['Default'], variationsEnabled: true, price: 2500, salePrice: 2200, variants: [{ name: 'Large' }] } : null
  };
  const result = buildOrder(base({ items: [{ id: 80, color: 'Default', variant: 'Large', qty: 1 }] }), { ...ctx, catalogue: brokenCatalogue });
  assert.ok(result.errors && result.errors.items);
});

test('sneaker orders are rejected unless the customer explicitly supplies a valid size', () => {
  const sneaker = { id: 901, slug: 'test-sneaker', name: 'Test Sneaker', category: 'Sneakers', price: 5000, salePrice: 5000, regularPrice: 5000, available: true, colors: ['White'], variationsEnabled: false, variants: [
    { name: '40', price: 5000, salePrice: 5000, regularPrice: 5000 }, { name: '41', price: 5000, salePrice: 5000, regularPrice: 5000 }
  ] };
  const sneakerCatalogue = { getProductById: id => Number(id) === 901 ? sneaker : null };
  const missingSize = buildOrder(base({ items: [{ id: 901, color: 'White', qty: 1 }] }), { ...ctx, catalogue: sneakerCatalogue });
  assert.ok(missingSize.errors?.items);
  const selectedSize = buildOrder(base({ items: [{ id: 901, color: 'White', variant: '41', qty: 1 }] }), { ...ctx, catalogue: sneakerCatalogue });
  assert.equal(selectedSize.errors, undefined, JSON.stringify(selectedSize.errors));
  assert.equal(selectedSize.draft.items[0].variant, '41');
});
