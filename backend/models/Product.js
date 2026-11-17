const mongoose = require('mongoose');

const variantSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  price: { type: Number, default: null, min: 0 },
  salePrice: { type: Number, default: null, min: 0 }
}, { _id: true });

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  legacyId: { type: Number, required: true, min: 1 },
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  price: { type: Number, required: true, min: 0 },
  salePrice: { type: Number, default: null, min: 0 },
  tag: { type: String, default: '', trim: true, maxlength: 80 },
  available: { type: Boolean, default: true },
  archived: { type: Boolean, default: false },
  isNew: { type: Boolean, default: false },
  image: { type: String, required: true, trim: true, maxlength: 1000 },
  images: { type: [{ type: String, trim: true, maxlength: 1000 }], default: [], validate: value => value.length <= 15 },
  description: { type: String, default: '', trim: true, maxlength: 2000 },
  keyFeatures: { type: [String], default: [], validate: value => value.length <= 30 },
  colors: { type: [String], default: [], validate: value => Array.isArray(value) && value.length <= 20 },
  colorImages: { type: mongoose.Schema.Types.Mixed, default: {} },
  // `models` remains optional for older product records; new catalogue entries use variants.
  models: { type: [String], default: [] },
  variants: { type: [variantSchema], default: [] },
  brand: { type: String, default: '', trim: true, maxlength: 80, index: true },
  productType: { type: String, default: '', trim: true, maxlength: 60, index: true },
  watchType: { type: String, default: '', trim: true, maxlength: 60, index: true },
  gender: { type: String, default: '', trim: true, maxlength: 40, index: true },
  stockQuantity: { type: Number, default: null, min: 0 }
}, { timestamps: true, suppressReservedKeysWarning: true });

schema.index({ shopId: 1, legacyId: 1 }, { unique: true });
schema.index({ shopId: 1, slug: 1 }, { unique: true });

module.exports = mongoose.model('Product', schema);
