const mongoose = require('mongoose');

const ROLES = ['super_admin', 'shop_admin', 'staff'];
const PERMISSIONS = ['orders:read', 'orders:manage', 'products:read', 'products:manage', 'inventory:read', 'inventory:manage', 'delivery:read', 'delivery:manage', 'customers:read', 'customers:manage', 'reports:read', 'settings:manage'];

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true },
  permissions: { type: [{ type: String, enum: PERMISSIONS }], default: [] },
  active: { type: Boolean, default: true },
  lastLoginAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('AdminUser', schema);
module.exports.ROLES = ROLES;
module.exports.PERMISSIONS = PERMISSIONS;
