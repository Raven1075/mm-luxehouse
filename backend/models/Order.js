const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
  productId: Number, name: String, category: String, color: String, variant: String, model: String,
  unitPrice: Number, qty: Number, lineTotal: Number
}, { _id: false });

const noteSchema = new mongoose.Schema({
  body: { type: String, required: true, maxlength: 500 },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true },
  authorName: { type: String, required: true, maxlength: 100 }
}, { timestamps: true });

const statusHistorySchema = new mongoose.Schema({
  from: { type: String, default: null },
  to: { type: String, required: true },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: false },
  changedByName: { type: String, maxlength: 100 },
  system: { type: Boolean, default: false }
}, { timestamps: true });

const schema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
  orderNumber: { type: String, required: true, unique: true },
  // Only the SHA-256 digest is persisted; the bearer token is emailed once.
  trackingTokenHash: { type: String, select: false, unique: true, sparse: true },
  emailTrackingTokenHash: { type: String, select: false, unique: true, sparse: true },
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
    courierName: { type: String, trim: true, maxlength: 100 },
    trackingReference: { type: String, trim: true, maxlength: 100 },
    trackingUrl: { type: String, trim: true, maxlength: 500 },
    customerUpdate: { type: String, trim: true, maxlength: 300 },
    gps: { latitude: Number, longitude: Number, accuracy: Number }
  },
  total: Number,
  legalAcceptance: { termsVersion: String, privacyVersion: String, acceptedAt: Date },
  notifications: {
    paymentConfirmationStatus: { type: String, enum: ['pending', 'sending', 'sent'], default: 'pending' },
    paymentConfirmationClaimedAt: Date,
    paymentConfirmationSentAt: Date
  },
  payment: {
    method: { type: String, enum: ['pod', 'mpesa', 'paystack'] },
    status: { type: String, enum: ['pay_on_delivery', 'pending', 'awaiting_delivery_confirmation', 'paid', 'failed', 'cancelled', 'expired'] },
    reference: { type: String, index: true, sparse: true },
    currency: { type: String, default: 'KES' },
    channel: String,
    // Payment destination can differ from the customer's delivery/contact number.
    phone: { type: String, trim: true, maxlength: 20 },
    initiatedAt: Date,
    lastVerifiedAt: Date,
    failureReason: { type: String, maxlength: 300 },
    paidAt: Date,
    expiredAt: Date,
    lateSuccessAt: Date,
    lateSuccessAmount: Number,
    lateSuccessReference: String
  },
  status: { type: String, enum: ['new', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled'], default: 'new' },
  notes: { type: [noteSchema], default: [] },
  statusHistory: { type: [statusHistorySchema], default: [] }
}, { timestamps: true });

module.exports = mongoose.model('Order', schema);
