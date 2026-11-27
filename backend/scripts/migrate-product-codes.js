const path = require('path');
const dotenv = require('dotenv');

// Match the backend server's configuration while also supporting a root .env.
// Existing shell/Render environment variables take precedence.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const Product = require('../models/Product');
const { generateProductSku } = require('../services/productSku');
const { invalidateStorefrontCatalogue } = require('../services/cache');

const applyChanges = process.argv.includes('--apply');

async function migrateProductCodes() {
  // Include every product, not only records with a missing SKU. Internal
  // legacyId values are deliberately never read-modified-written here.
  const products = await Product.find({})
    .populate('categoryId', 'name')
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  if (!products.length) {
    console.log('No products found. Nothing to renumber.');
    return;
  }

  console.log(`${applyChanges ? 'APPLY MODE' : 'DRY RUN'}: ${products.length} product(s) will receive newly generated SKUs.`);
  console.log('MongoDB _id, legacyId, product URLs, and order references will remain unchanged.');

  const preview = [];
  const generatedThisRun = new Set();
  let updated = 0;
  for (const product of products) {
    const categoryName = product.categoryId?.name || 'Product';
    const tenantKey = product.shopId ? String(product.shopId) : 'global';
    let sku = await generateProductSku(product.shopId || null, categoryName);
    while (generatedThisRun.has(`${tenantKey}:${sku}`)) {
      sku = await generateProductSku(product.shopId || null, categoryName);
    }
    generatedThisRun.add(`${tenantKey}:${sku}`);
    if (preview.length < 8) preview.push({ name: product.name, oldSku: product.sku || '(none)', newSku: sku, legacyId: product.legacyId });

    if (applyChanges) {
      const result = await Product.updateOne({ _id: product._id }, { $set: { sku } });
      if (result.matchedCount !== 1) throw new Error(`Product ${product._id} disappeared during migration. Stopped after ${updated} updates.`);
      updated += 1;
    }
  }

  console.table(preview);
  if (!applyChanges) {
    console.log(`Dry run complete. ${products.length} new SKUs were preview-generated; no database records were changed.`);
    console.log('To apply the renumbering, run: npm run migrate:product-codes -- --apply');
    return;
  }

  await invalidateStorefrontCatalogue();
  console.log(`Product SKU renumbering complete. ${updated} product(s) received new SKUs; internal product IDs and legacy IDs were preserved.`);
}

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is not set. Configure the intended database in your root .env file.');
  process.exitCode = 1;
} else {
  mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
    .then(migrateProductCodes)
    .catch(error => { console.error(`Product SKU renumbering failed: ${error.message}`); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
}
