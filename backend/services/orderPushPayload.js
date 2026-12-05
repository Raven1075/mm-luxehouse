function buildOrderNotificationPayload(order) {
  const orderId = String(order && order._id || '').trim();
  if (!orderId || !/^[a-f0-9]{24}$/i.test(orderId)) {
    throw new Error('A valid order ID is required to create an order notification.');
  }
  return {
    title: 'New order · M&M Luxe House',
    body: `${order.orderNumber} · ${order.customer?.name || 'Customer'} · KSh ${Number(order.total || 0).toLocaleString('en-KE')}`,
    tag: `order-${order.orderNumber || orderId}`,
    url: `/#/orders/${encodeURIComponent(orderId)}`
  };
}

module.exports = { buildOrderNotificationPayload };
