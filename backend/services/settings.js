const Setting = require('../models/Setting');
const { DEFAULT_SETTINGS } = require('./delivery');

async function loadSettings(filter = {}) {
  const rows = await Setting.find(filter).lean();
  return rows.reduce((all, row) => ({ ...all, [row.key]: row.value }), { ...DEFAULT_SETTINGS });
}

async function ensureSettings() {
  await Promise.all(Object.entries(DEFAULT_SETTINGS).map(([key, value]) =>
    Setting.updateOne({ key }, { $setOnInsert: { key, value } }, { upsert: true })));
  // One-time: databases created before the parcel fee was agreed (KSh 300) still hold a blank fee.
  if (!(await Setting.exists({ key: 'parcelFeeDefaultApplied' }))) {
    await Setting.updateOne({ key: 'parcelFee', value: null }, { $set: { value: 300 } });
    await Setting.updateOne({ key: 'parcelFeeDefaultApplied' }, { $setOnInsert: { key: 'parcelFeeDefaultApplied', value: true } }, { upsert: true });
  }
}

module.exports = { loadSettings, ensureSettings };
