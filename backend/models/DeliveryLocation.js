const mongoose = require('mongoose');

const ZONES = ['cbd', 'gikomba', 'ngara', 'close', 'mid', 'far', 'extended', 'excluded', 'parcel'];
const TYPES = ['nairobi_direct', 'parcel', 'manual_review'];

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  slug: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  aliases: { type: [String], default: [] },
  region: { type: String, default: '', trim: true },
  zone: { type: String, enum: ZONES, required: true },
  deliveryType: { type: String, enum: TYPES, required: true },
  // null fee: parcel uses the configured parcel fee; otherwise the fee is "to be confirmed"
  fee: { type: Number, default: null, min: 0 },
  paymentOnDelivery: { type: Boolean, default: false },
  // Reference coordinates. Only used for GPS matching once verified.
  latitude: { type: Number, default: null, min: -90, max: 90 },
  longitude: { type: Number, default: null, min: -180, max: 180 },
  coordinatesVerified: { type: Boolean, default: false },
  radiusKm: { type: Number, default: null, min: 0.1, max: 50 },
  active: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('DeliveryLocation', schema);
module.exports.ZONES = ZONES;
module.exports.TYPES = TYPES;
