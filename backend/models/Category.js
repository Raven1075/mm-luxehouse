const mongoose = require('mongoose');
const { invalidateStorefrontCatalogue } = require('../services/cache');

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 100 },
  active: { type: Boolean, default: true },
  attributes: { type: [{ key: { type: String, trim: true, maxlength: 60, required: true }, label: { type: String, trim: true, maxlength: 80, required: true }, type: { type: String, enum: ['select', 'text', 'number'], default: 'select' }, options: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] }, required: { type: Boolean, default: false }, unit: { type: String, trim: true, maxlength: 20, default: '' } }], default: [] },
  sortOrder: { type: Number, default: 0 }
}, { timestamps: true });

schema.index({ shopId: 1, slug: 1 }, { unique: true });

schema.post(['save', 'findOneAndUpdate', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'bulkWrite'], () => { void invalidateStorefrontCatalogue(); });

module.exports = mongoose.model('Category', schema);
