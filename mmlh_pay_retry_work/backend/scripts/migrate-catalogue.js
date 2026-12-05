require('dotenv').config();
const mongoose = require('mongoose');
const { importFallbackCatalogue } = require('../services/catalogueMigration');

mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
  .then(importFallbackCatalogue)
  .then(result => console.log(`Catalogue import complete. ${result.productsAdded} product(s) added.`))
  .catch(error => { console.error(`Catalogue import failed: ${error.message}`); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
