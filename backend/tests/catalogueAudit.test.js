const test = require('node:test');
const assert = require('node:assert/strict');
const { auditCatalogue } = require('../services/catalogueAudit');

test('catalogue audit accepts a complete product with untracked stock', () => {
  const report = auditCatalogue([{
    legacyId: 1, sku: 'MMLH-WT-ABCDE', slug: 'classic-watch', name: 'Classic Watch',
    categoryId: { _id: 'cat1', name: 'Timepieces' }, price: 5000, salePrice: 4500,
    stockQuantity: null, image: 'https://example.com/watch.jpg', images: ['https://example.com/watch.jpg'],
    variants: [{ name: 'Standard', price: 5000, salePrice: 4500 }], available: true
  }]);
  assert.equal(report.errors, 0);
  assert.equal(report.warnings, 0);
  assert.equal(report.summary.untrackedStock, 1);
});

test('catalogue audit flags duplicate SKUs, missing image/category and invalid prices', () => {
  const base = {
    categoryId: { _id: 'cat1', name: 'Timepieces' }, price: 100, salePrice: 90,
    stockQuantity: 4, image: '/uploads/watch.jpg', images: ['/uploads/watch.jpg']
  };
  const report = auditCatalogue([
    { ...base, legacyId: 1, sku: 'MMLH-ONE', slug: 'watch-one', name: 'Watch One' },
    { ...base, legacyId: 2, sku: 'mmlh-one', slug: 'watch-two', name: 'Watch Two', categoryId: null, image: '', images: [], price: 80, salePrice: 100 }
  ]);
  assert.ok(report.issues.some(issue => issue.code === 'duplicate_sku'));
  assert.ok(report.issues.some(issue => issue.code === 'missing_category'));
  assert.ok(report.issues.some(issue => issue.code === 'missing_image'));
  assert.ok(report.issues.some(issue => issue.code === 'invalid_pricing'));
});
