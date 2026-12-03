require('dotenv').config();
const mongoose = require('mongoose');
const Product = require('../models/Product');
const { auditCatalogue } = require('../services/catalogueAudit');

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set. Add it to the environment before running the read-only catalogue audit.');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 12000 });
  const products = await Product.find({ shopId: null })
    .populate('categoryId', 'name')
    .select('legacyId sku slug name categoryId price salePrice variants stockQuantity image images available archived')
    .sort({ legacyId: 1 }).lean();
  const report = auditCatalogue(products);
  console.log(JSON.stringify(report, null, 2));
  if (report.errors) process.exitCode = 2;
}

main()
  .catch(error => { console.error(`Catalogue audit failed: ${error.message}`); process.exitCode = 1; })
  .finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
