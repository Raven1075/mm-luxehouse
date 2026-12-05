const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  eventHash: { type: String, required: true, unique: true, index: true },
  event: { type: String, required: true, maxlength: 80 },
  reference: { type: String, required: true, maxlength: 120, index: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  status: { type: String, enum: ['pending', 'processing', 'processed', 'ignored'], default: 'pending', index: true },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now, index: true },
  lastError: { type: String, maxlength: 500, default: '' },
  processedAt: Date
}, { timestamps: true });

module.exports = mongoose.models.PaystackWebhookEvent || mongoose.model('PaystackWebhookEvent', schema);
