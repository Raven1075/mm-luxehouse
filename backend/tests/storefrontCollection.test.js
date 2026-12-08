const test = require('node:test');
const assert = require('node:assert/strict');
const { productCollectionType } = require('../../frontend/js/products');

test('timepiece collection classification is isolated from scent references', () => {
  assert.equal(productCollectionType({ category: 'Watches', name: 'Rose perfume-inspired dial' }), 'timepieces');
  assert.equal(productCollectionType({ category: 'Timepieces', description: 'A refined everyday watch' }), 'timepieces');
});

test('perfume collection classification is isolated from watch references', () => {
  assert.equal(productCollectionType({ category: 'Perfumes', name: 'Watch-shaped fragrance bottle' }), 'scents');
  assert.equal(productCollectionType({ category: 'Fragrances', attributes: { scent_family: 'Woody' } }), 'scents');
});

test('generic accessory products use their explicit product classification', () => {
  assert.equal(productCollectionType({ category: 'Accessories', watchType: 'Wristwatch' }), 'timepieces');
  assert.equal(productCollectionType({ category: 'Accessories', name: 'Eau de toilette' }), 'scents');
});

test('sneaker collection classification stays separate from timepieces and scents', () => {
  assert.equal(productCollectionType({ category: 'Sneakers', name: 'Everyday Runner' }), 'sneakers');
  assert.equal(productCollectionType({ category: 'Sneakers › Men', attributes: { size: '42' } }), 'sneakers');
  assert.equal(productCollectionType({ category: 'Accessories', name: 'Leather sneaker care kit' }), '');
});
