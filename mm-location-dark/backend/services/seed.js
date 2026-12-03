const DeliveryLocation = require('../models/DeliveryLocation');
const { records } = require('../data/deliveryLocations');
const { ensureSettings } = require('./settings');

// Inserts missing locations only. Existing rows (and any admin edits to them) are never overwritten.
async function seedDeliveryLocations() {
  const result = await DeliveryLocation.bulkWrite(records.map(record => ({
    updateOne: { filter: { slug: record.slug }, update: { $setOnInsert: record }, upsert: true }
  })), { ordered: false });
  await ensureSettings();
  return result.upsertedCount;
}

module.exports = { seedDeliveryLocations };
