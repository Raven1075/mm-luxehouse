require('dotenv').config();
const mongoose = require('mongoose');
const { seedDeliveryLocations } = require('../services/seed');

mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mm_luxe_house')
  .then(() => seedDeliveryLocations())
  .then(count => console.log(`Seed complete. ${count} new delivery location(s) added.`))
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
