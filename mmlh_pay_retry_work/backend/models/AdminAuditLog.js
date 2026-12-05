const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null, index: true },
  action: { type: String, required: true, maxlength: 100 },
  entityType: { type: String, required: true, maxlength: 80 },
  entityId: { type: String, default: '', maxlength: 100 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  ip: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('AdminAuditLog', schema);
