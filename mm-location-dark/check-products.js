require('dotenv').config();

const mongoose = require('mongoose');
const Product = require('./backend/models/Product');

async function checkProducts() {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is not configured.');
    }

    console.log('Connecting to MongoDB...');

    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 15000
    });

    console.log('Connected successfully.\n');

    // Count all products
    const total = await Product.countDocuments();

    // Count products without product codes
    const missing = await Product.countDocuments({
      $or: [
        { sku: { $exists: false } },
        { sku: null },
        { sku: '' }
      ]
    });

    // Count products with codes
    const assigned = await Product.countDocuments({
      sku: { $exists: true, $type: 'string', $ne: '' }
    });

    // Display results
    console.log('========== PRODUCT CODE REPORT ==========');
    console.log('Total products:', total);
    console.log('Products with codes:', assigned);
    console.log('Products missing codes:', missing);
    console.log('=========================================');

    if (missing === 0) {
      console.log('\nAll products have product codes.');
    } else {
      console.log(`\n${missing} products still need product codes.`);
    }

  } catch (error) {
    console.error('\nProduct check failed:', error.message);
    process.exitCode = 1;

  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log('\nMongoDB connection closed.');
    }
  }
}

checkProducts();