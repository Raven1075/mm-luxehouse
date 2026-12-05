const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  previousQuantity: { type: Number, required: true, min: 0 },
  adjustment: { type: Number, required: true },
  nextQuantity: { type: Number, required: true, min: 0 },
  reason: { type: String, required: true, maxlength: 240 },
  actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true }
}, { timestamps: true });

module.exports = mongoose.model('InventoryAdjustment', schema);
