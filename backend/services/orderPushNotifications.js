const PushSubscription = require('../models/PushSubscription');
const { sendWebPush } = require('./webPush');

async function sendOrderPushNotifications(order) {
  let subscriptions;
  try { subscriptions = await PushSubscription.find({}).lean(); }
  catch (error) { console.error('[order-push] could not load subscriptions:', error.message); return; }
  if (!subscriptions.length) return;
  const payload = {
    title: 'New order · M&M Luxe House',
    body: `${order.orderNumber} · ${order.customer?.name || 'Customer'} · KSh ${Number(order.total || 0).toLocaleString('en-KE')}`,
    tag: `order-${order.orderNumber}`,
    url: '/#/orders'
  };
  await Promise.all(subscriptions.map(async subscription => {
    try {
      const result = await sendWebPush(subscription, payload);
      if (result.expired) await PushSubscription.deleteOne({ _id: subscription._id });
      else await PushSubscription.updateOne({ _id: subscription._id }, { $set: { lastUsedAt: new Date() } });
    } catch (error) {
      console.error(`[order-push] delivery failed for subscription ${subscription._id}:`, error.message);
    }
  }));
}

module.exports = { sendOrderPushNotifications };
