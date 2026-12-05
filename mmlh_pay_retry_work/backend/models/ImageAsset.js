const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  url: { type: String, required: true, trim: true, maxlength: 1000 },
  publicId: { type: String, required: true, trim: true, maxlength: 255 },
  resourceType: { type: String, enum: ['image', 'video'], default: 'image', index: true },
  duration: { type: Number, default: 0, min: 0 },
  originalName: { type: String, default: '', trim: true, maxlength: 180 },
  format: { type: String, default: '', trim: true, maxlength: 12 },
  bytes: { type: Number, default: 0, min: 0 },
  width: { type: Number, default: 0, min: 0 },
  height: { type: Number, default: 0, min: 0 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null }
}, { timestamps: true });

schema.index({ shopId: 1, publicId: 1 }, { unique: true });
schema.index({ shopId: 1, originalName: 'text' });
module.exports = mongoose.model('ImageAsset', schema);
