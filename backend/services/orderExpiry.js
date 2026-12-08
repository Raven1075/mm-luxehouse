'use strict';

const Order = require('../models/Order');
const { releaseInventory } = require('./inventory');

const PAYMENT_EXPIRY_MS = 5 * 60 * 1000;

async function expireAwaitingPaymentOrders({ now = new Date(), limit = 100 } = {}) {
  const cutoff = new Date(now.getTime() - PAYMENT_EXPIRY_MS);
  const expired = [];
  for (let index = 0; index < limit; index += 1) {
    const eligible = {
      status: { $in: ['new', 'confirmed'] },
      'payment.status': 'pending',
      $or: [
        { 'payment.initiatedAt': { $lte: cutoff } },
        { 'payment.initiatedAt': { $exists: false }, createdAt: { $lte: cutoff } }
      ]
    };
    const candidate = await Order.findOne(eligible).sort({ createdAt: 1 }).lean();
    if (!candidate) break;
    const order = await Order.findOneAndUpdate({
      _id: candidate._id, status: candidate.status, 'payment.status': 'pending',
      $or: [
        { 'payment.initiatedAt': { $lte: cutoff } },
        { 'payment.initiatedAt': { $exists: false }, createdAt: { $lte: cutoff } }
      ]
    }, {
      $set: {
        status: 'cancelled',
        'payment.status': 'expired',
        'payment.expiredAt': now,
        'payment.failureReason': 'Payment was not completed within 5 minutes.'
      },
      $push: { statusHistory: { from: candidate.status, to: 'cancelled', changedByName: 'System', system: true, createdAt: now, updatedAt: now } }
    }, { new: true });
    if (!order) continue;
    try {
      await releaseInventory((order.items || []).map(item => ({ legacyId: item.productId, quantity: Number(item.qty) || 0 })), order.shopId || null);
    } catch (error) {
      console.error(`[order-expiry] inventory release failed for ${order.orderNumber}: ${error.message}`);
    }
    expired.push(order.orderNumber);
    console.log(`[order-expiry] Order ${order.orderNumber} expired after 5 minutes awaiting payment.`);
  }
  return expired;
}

module.exports = { PAYMENT_EXPIRY_MS, expireAwaitingPaymentOrders };
