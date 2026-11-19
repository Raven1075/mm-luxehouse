const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 20 },
  email: { type: String, default: '', trim: true, lowercase: true, maxlength: 254 },
  orderCount: { type: Number, default: 0, min: 0 },
  orderTotal: { type: Number, default: 0, min: 0 },
  lastOrderAt: { type: Date, default: null },
  notes: { type: String, default: '', maxlength: 1000 }
}, { timestamps: true });

schema.index({ shopId: 1, phone: 1 }, { unique: true });

module.exports = mongoose.model('Customer', schema);
