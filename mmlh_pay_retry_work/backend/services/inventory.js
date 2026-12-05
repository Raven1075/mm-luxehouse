const Product = require('../models/Product');
const { hasTrackedStock } = require('./inventoryRules');

function quantities(items) {
  return items.reduce((all, item) => all.set(item.productId, (all.get(item.productId) || 0) + item.qty), new Map());
}

async function reserveInventory(items, shopId = null) {
  const reserved = [];
  try {
    for (const [legacyId, quantity] of quantities(items)) {
      const product = await Product.findOne({ shopId, legacyId }).lean();
      // Treat both explicit null and legacy undefined values as untracked stock.
      // Without this guard, older records could incorrectly fail the atomic reservation.
      if (!hasTrackedStock(product)) continue;
      const result = await Product.updateOne({ _id: product._id, stockQuantity: { $gte: quantity } }, { $inc: { stockQuantity: -quantity } });
      if (!result.modifiedCount) {
        await releaseInventory(reserved, shopId);
        return false;
      }
      reserved.push({ legacyId, quantity });
    }
    return reserved;
  } catch (error) {
    await releaseInventory(reserved, shopId);
    throw error;
  }
}

async function releaseInventory(reserved, shopId = null) {
  // Never increment untracked/null stock. Older catalogue products intentionally use null.
  await Promise.all(reserved.map(item => Product.updateOne(
    { shopId, legacyId: item.legacyId, stockQuantity: { $type: 'number' } },
    { $inc: { stockQuantity: item.quantity } }
  )));
}

module.exports = { reserveInventory, releaseInventory, quantities };
