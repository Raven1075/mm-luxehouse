const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
  category: { type: String, default: 'Watches', trim: true, maxlength: 80 },
  country: { type: String, default: '', trim: true, maxlength: 80 },
  logo: { type: String, default: '', trim: true, maxlength: 1000 },
  description: { type: String, default: '', trim: true, maxlength: 1000 },
  active: { type: Boolean, default: true, index: true },
  featured: { type: Boolean, default: false, index: true },
  sortOrder: { type: Number, default: 0 }
}, { timestamps: true });

schema.index({ shopId: 1, slug: 1 }, { unique: true });
schema.index({ shopId: 1, name: 1 }, { unique: true });
module.exports = mongoose.model('Brand', schema);
