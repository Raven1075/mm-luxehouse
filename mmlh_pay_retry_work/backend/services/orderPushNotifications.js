const PushSubscription = require('../models/PushSubscription');
const { sendWebPush } = require('./webPush');

const { buildOrderNotificationPayload } = require('./orderPushPayload');

async function sendOrderPushNotifications(order) {
  let subscriptions;
  try { subscriptions = await PushSubscription.find({}).lean(); }
  catch (error) { console.error('[order-push] could not load subscriptions:', error.message); return; }
  if (!subscriptions.length) return;
  let payload;
  try { payload = buildOrderNotificationPayload(order); }
  catch (error) { console.error('[order-push] skipped notification:', error.message); return; }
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
