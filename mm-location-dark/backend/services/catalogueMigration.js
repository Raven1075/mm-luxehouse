const Category = require('../models/Category');
const Product = require('../models/Product');
const fallbackCatalogue = require('../../frontend/js/products.js');

async function importFallbackCatalogue() {
  const categories = fallbackCatalogue.categories.filter(name => name !== 'All');
  await Category.bulkWrite(categories.map((name, index) => ({
    updateOne: { filter: { shopId: null, slug: slugify(name) }, update: { $setOnInsert: { shopId: null, name, slug: slugify(name), sortOrder: index } }, upsert: true }
  })));
  const categoryRows = await Category.find({ shopId: null }).lean();
  const categoryIds = new Map(categoryRows.map(category => [category.name, category._id]));
  const operations = fallbackCatalogue.products.map(product => ({
    updateOne: {
      filter: { shopId: null, legacyId: product.id },
      update: { $setOnInsert: { shopId: null, legacyId: product.id, categoryId: categoryIds.get(product.category), slug: product.slug, name: product.name, price: product.price, tag: product.tag, available: product.available, isNew: product.isNew, image: product.image, description: product.description, colors: product.colors, models: product.models } },
      upsert: true
    }
  }));
  const result = await Product.bulkWrite(operations, { ordered: false });
  return { categories: categories.length, productsAdded: result.upsertedCount };
}

function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

module.exports = { importFallbackCatalogue, slugify };
