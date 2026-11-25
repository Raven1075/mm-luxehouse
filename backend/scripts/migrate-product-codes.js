require('dotenv').config();
const mongoose = require('mongoose');
const Product = require('../models/Product');
require('../models/Category')
const { generateProductSku } = require('../services/productSku');

async function migrateProductCodes() {
  const products = await Product.find({ $or: [{ sku: { $exists: false } }, { sku: null }, { sku: '' }] })
    .select('_id shopId categoryId')
    .populate('categoryId', 'name')
    .sort({ shopId: 1, legacyId: 1 });
  let updated = 0;
  for (const product of products) {
    const sku = await generateProductSku(product.shopId || null, product.categoryId?.name || 'Product');
    const result = await Product.updateOne({ _id: product._id, $or: [{ sku: { $exists: false } }, { sku: null }, { sku: '' }] }, { $set: { sku } });
    updated += result.modifiedCount || 0;
  }
  await Product.collection.createIndex(
    { shopId: 1, sku: 1 },
    { unique: true, partialFilterExpression: { sku: { $type: 'string' } }, name: 'shopId_1_sku_1' }
  );
  const remaining = await Product.countDocuments({ $or: [{ sku: { $exists: false } }, { sku: null }, { sku: '' }] });
  console.log(`Product code migration complete: ${updated} assigned; ${remaining} remaining.`);
  if (remaining) throw new Error('Some products still do not have product codes. Rerun the migration.');
}

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is required.');
  process.exitCode = 1;
} else {
  mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
    .then(migrateProductCodes)
    .catch(error => { console.error(`Product code migration failed: ${error.message}`); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
}
