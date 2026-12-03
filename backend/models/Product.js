const mongoose = require('mongoose');
const { invalidateStorefrontCatalogue } = require('../services/cache');

const variantSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  price: { type: Number, default: null, min: 0 },
  salePrice: { type: Number, default: null, min: 0 }
}, { _id: true });

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  legacyId: { type: Number, required: true, min: 1 },
  sku: { type: String, trim: true, uppercase: true, maxlength: 40, default: null },
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  brandId: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null, index: true },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
  seoTitle: { type: String, default: '', trim: true, maxlength: 70 },
  metaDescription: { type: String, default: '', trim: true, maxlength: 170 },
  focusKeyword: { type: String, default: '', trim: true, maxlength: 100 },
  secondaryKeywords: { type: [{ type: String, trim: true, maxlength: 100 }], default: [], validate: value => value.length <= 12 },
  seoDescription: { type: String, default: '', trim: true, maxlength: 500 },
  imageAltText: { type: String, default: '', trim: true, maxlength: 180 },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  price: { type: Number, required: true, min: 0 },
  salePrice: { type: Number, default: null, min: 0 },
  tag: { type: String, default: '', trim: true, maxlength: 80 },
  labels: { type: [{ type: String, enum: ['best_selling', 'new', 'limited', 'hot_deals'] }], default: [], validate: value => value.length <= 4 && new Set(value).size === value.length },
  customLabels: { type: [{ type: String, trim: true, maxlength: 40 }], default: [], validate: value => value.length <= 8 && new Set(value.map(label => label.toLowerCase())).size === value.length },
  available: { type: Boolean, default: true },
  archived: { type: Boolean, default: false },
  isNew: { type: Boolean, default: false },
  image: { type: String, required: true, trim: true, maxlength: 1000 },
  images: { type: [{ type: String, trim: true, maxlength: 1000 }], default: [], validate: value => value.length <= 15 },
  videos: { type: [{ type: String, trim: true, maxlength: 1000 }], default: [], validate: value => value.length <= 3 },
  description: { type: String, default: '', trim: true, maxlength: 2000 },
  keyFeatures: { type: [String], default: [], validate: value => value.length <= 30 },
  colors: { type: [String], default: [], validate: value => Array.isArray(value) && value.length <= 20 },
  colorImages: { type: mongoose.Schema.Types.Mixed, default: {} },
  // `models` remains optional for older product records; new catalogue entries use variants.
  models: { type: [String], default: [] },
  variants: { type: [variantSchema], default: [] },
  variationsEnabled: { type: Boolean, default: false },
  defaultVariantId: { type: mongoose.Schema.Types.ObjectId, default: null },
  brand: { type: String, default: '', trim: true, maxlength: 80, index: true },
  productType: { type: String, default: '', trim: true, maxlength: 120, index: true },
  watchType: { type: String, default: '', trim: true, maxlength: 120, index: true },
  gender: { type: String, default: '', trim: true, maxlength: 40, index: true },
  attributes: { type: mongoose.Schema.Types.Mixed, default: {} },
  stockQuantity: { type: Number, default: null, min: 0, validate: { validator: value => value == null || Number.isInteger(value), message: 'Stock quantity must be a whole number.' } }
}, { timestamps: true, suppressReservedKeysWarning: true });

schema.index({ shopId: 1, legacyId: 1 }, { unique: true });
schema.index({ shopId: 1, sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: 'string' } } });
schema.index({ shopId: 1, slug: 1 }, { unique: true });

// Keep invalid pricing out even when a product is written outside the admin
// route. Existing products with no salePrice remain valid and are treated as
// selling at their regular price until an administrator edits them.
schema.pre('validate', function validatePricing(next) {
  const regularPrice = Number(this.price);
  const validSale = (salePrice, referencePrice) => salePrice == null || (Number.isFinite(Number(salePrice)) && Number(salePrice) >= 0 && Number(salePrice) <= referencePrice);
  if (!Number.isFinite(regularPrice) || regularPrice < 0 || !validSale(this.salePrice, regularPrice)) {
    this.invalidate('salePrice', 'Sale price must be a non-negative amount no greater than the regular price.');
  }
  (this.variants || []).forEach((variant, index) => {
    const variantRegular = variant.price == null ? regularPrice : Number(variant.price);
    if (!Number.isFinite(variantRegular) || variantRegular < 0 || !validSale(variant.salePrice, variantRegular)) {
      this.invalidate(`variants.${index}.salePrice`, 'Option sale price must be a non-negative amount no greater than its regular price.');
    }
  });
  if (this.defaultVariantId && !(this.variants || []).some(variant => String(variant._id) === String(this.defaultVariantId))) {
    this.invalidate('defaultVariantId', 'The default option must belong to this product.');
  }
  if (this.variationsEnabled && !(this.variants || []).length) this.invalidate('variants', 'Add at least one option before enabling purchase options.');
  next();
});

schema.post(['save', 'findOneAndUpdate', 'updateMany', 'deleteOne', 'deleteMany'], () => { void invalidateStorefrontCatalogue(); });

module.exports = mongoose.model('Product', schema);
