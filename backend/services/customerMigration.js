const Order = require('../models/Order');
const { findOrCreateCustomer, recordCustomerOrder } = require('./customers');

async function backfillCustomers() {
  const orders = await Order.find({ customerId: null }).sort({ createdAt: 1 });
  let linked = 0;
  for (const order of orders) {
    if (!order.customer || !order.customer.phone) continue;
    const customer = await findOrCreateCustomer(order.customer, order.shopId || null);
    const result = await Order.updateOne({ _id: order._id, customerId: null }, { $set: { customerId: customer._id } });
    if (result.modifiedCount) {
      await recordCustomerOrder(customer._id, order.total || 0, order.createdAt || new Date());
      linked += 1;
    }
  }
  return linked;
}

module.exports = { backfillCustomers };
