const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
  productId: Number, name: String, category: String, color: String, model: String,
  unitPrice: Number, qty: Number, lineTotal: Number
}, { _id: false });

const schema = new mongoose.Schema({
  orderNumber: { type: String, required: true, unique: true },
  customer: { name: String, phone: String, email: String },
  items: [itemSchema],
  subtotal: Number,
  delivery: {
    method: { type: String, enum: ['nairobi_direct', 'parcel', 'manual_review'] },
    locationSlug: String,
    locationName: String,
    zone: String,
    region: String,
    fee: { type: Number, default: 0 },
    feePending: { type: Boolean, default: false },
    source: { type: String, enum: ['gps', 'search', 'manual'] },
    estate: String, street: String, landmark: String, instructions: String,
    gps: { latitude: Number, longitude: Number, accuracy: Number }
  },
  total: Number,
  payment: {
    method: { type: String, enum: ['pod', 'mpesa'] },
    status: { type: String, enum: ['pay_on_delivery', 'pending', 'awaiting_delivery_confirmation', 'paid'] }
  },
  status: { type: String, default: 'new' }
}, { timestamps: true });

module.exports = mongoose.model('Order', schema);
