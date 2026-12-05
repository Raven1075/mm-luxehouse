require('dotenv').config();
const mongoose = require('mongoose');
const { backfillCustomers } = require('../services/customerMigration');

mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
  .then(backfillCustomers)
  .then(count => console.log(`Customer backfill complete. ${count} order(s) linked.`))
  .catch(error => { console.error(`Customer backfill failed: ${error.message}`); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
