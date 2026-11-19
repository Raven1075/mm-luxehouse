const Customer = require('../models/Customer');

async function findOrCreateCustomer(customer, shopId = null) {
  return Customer.findOneAndUpdate(
    { shopId, phone: customer.phone },
    { $set: { name: customer.name, email: customer.email || '' }, $setOnInsert: { shopId, phone: customer.phone } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
}

async function recordCustomerOrder(customerId, total, orderedAt = new Date()) {
  return Customer.findByIdAndUpdate(customerId, { $inc: { orderCount: 1, orderTotal: total }, $max: { lastOrderAt: orderedAt } }, { new: true });
}

module.exports = { findOrCreateCustomer, recordCustomerOrder };
