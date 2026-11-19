require('dotenv').config();
const mongoose = require('mongoose');
const Product = require('../models/Product');

// One-time compatibility migration. It snapshots the selling price that legacy
// records previously derived from `price`, so later regular-price edits cannot
// alter what new customers are charged.
async function migratePricing() {
  const result = await Product.updateMany(
    { salePrice: null },
    [{ $set: { salePrice: '$price' } }]
  );
  console.log(`Pricing migration complete. ${result.modifiedCount} product(s) now have an explicit sale price.`);
}

mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
  .then(migratePricing)
  .catch(error => { console.error(`Pricing migration failed: ${error.message}`); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
