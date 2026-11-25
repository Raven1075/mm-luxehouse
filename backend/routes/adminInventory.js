const express = require('express');
const Product = require('../models/Product');
const InventoryAdjustment = require('../models/InventoryAdjustment');
const { requirePermission, dataScope } = require('../middleware/adminAuth');
const { audit } = require('../services/audit');
const { invalidateStorefrontCatalogue } = require('../services/cache');

const router = express.Router();

router.use((req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  res.on('finish', () => { if (res.statusCode >= 200 && res.statusCode < 300) void invalidateStorefrontCatalogue(); });
  next();
});

function scope(req) {
  return dataScope(req);
}

function shopDataScope(req) {
  if (req.adminUser.role === 'super_admin' && !req.shopId) return {};
  const selectedShop = req.shopId ? { shopId: req.shopId } : null;
  return selectedShop ? { $or: [selectedShop, { shopId: null }] } : { shopId: null };
}

function cleanReason(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240) : '';
}

router.get('/', requirePermission('inventory:read'), async (req, res, next) => {
  try {
    const filter = shopDataScope(req);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (q) { const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); filter.$and = [...(filter.$and || []), { $or: [{ name: new RegExp(escaped, 'i') }, { sku: new RegExp(escaped, 'i') }] }]; }
    const stock = req.query.stock;
    if (stock === 'tracked') filter.stockQuantity = { $ne: null };
    else if (stock === 'untracked') filter.stockQuantity = null;
    else if (stock === 'out') filter.stockQuantity = 0;
    else if (stock === 'low') filter.stockQuantity = { $gt: 0, $lte: 5 };
    else if (stock === 'attention') filter.stockQuantity = { $lte: 5 };
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const sort = req.query.sort === 'stock' ? { stockQuantity: 1, name: 1 } : { name: 1 };
    const [products, total] = await Promise.all([Product.find(filter).select('legacyId sku name available stockQuantity price image categoryId').populate('categoryId', 'name').sort(sort).skip((page - 1) * limit).limit(limit).lean(), Product.countDocuments(filter)]);
    res.json({ inventory: products.map(product => ({ ...product, category: product.categoryId?.name || '' })), pagination: { page, limit, total, pages: Math.ceil(total / limit) }, lowStockThreshold: 5 });
  } catch (error) { next(error); }
});

router.get('/adjustments', requirePermission('inventory:read'), async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const filter = shopDataScope(req);
    if (req.query.productId) filter.productId = req.query.productId;
    const [entries, total] = await Promise.all([InventoryAdjustment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('productId', 'name').populate('actorUserId', 'name').lean(), InventoryAdjustment.countDocuments(filter)]);
    const adjustments = entries.map(entry => ({ ...entry, productName: entry.productId?.name || 'Product', actorName: entry.actorUserId?.name || 'Administrator', kind: 'adjustment' }));
    res.json({ adjustments, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

router.get('/:id/adjustments', requirePermission('inventory:read'), async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, ...shopDataScope(req) }).lean();
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    const adjustments = await InventoryAdjustment.find({ productId: product._id, ...shopDataScope(req) }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ adjustments });
  } catch (error) { next(error); }
});

router.put('/:id', requirePermission('inventory:manage'), async (req, res, next) => {
  try {
    const stockQuantity = req.body && req.body.stockQuantity;
    const quantity = stockQuantity === null || stockQuantity === '' ? null : Number(stockQuantity);
    if (quantity !== null && (!Number.isInteger(quantity) || quantity < 0)) return res.status(400).json({ message: 'Stock quantity must be a non-negative whole number or blank.' });
    const product = await Product.findOne({ _id: req.params.id, ...shopDataScope(req) });
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    const previousQuantity = product.stockQuantity;
    if (req.body && req.body.expectedQuantity !== undefined && req.body.expectedQuantity !== previousQuantity) return res.status(409).json({ message: 'Stock changed. Refresh and try again.' });
    const reason = cleanReason(req.body && req.body.reason);
    if (!reason) return res.status(400).json({ message: 'Provide a reason for this stock change.' });
    product.stockQuantity = quantity;
    await product.save();
    if (previousQuantity !== quantity) {
      await InventoryAdjustment.create({
        shopId: product.shopId,
        productId: product._id,
        previousQuantity: previousQuantity === null ? 0 : previousQuantity,
        adjustment: quantity === null ? 0 : quantity - (previousQuantity || 0),
        nextQuantity: quantity === null ? 0 : quantity,
        reason,
        actorUserId: req.adminUser._id
      });
    }
    await audit(req, 'inventory.quantity_set', 'Product', product._id, { previousQuantity, quantity });
    res.json({ inventory: { id: String(product._id), stockQuantity: product.stockQuantity } });
  } catch (error) { next(error); }
});

router.post('/:id/adjustments', requirePermission('inventory:manage'), async (req, res, next) => {
  try {
    const adjustment = Number(req.body && req.body.adjustment);
    const reason = cleanReason(req.body && req.body.reason);
    if (!Number.isInteger(adjustment) || adjustment === 0 || !reason) return res.status(400).json({ message: 'Provide a non-zero whole-number adjustment and a reason.' });
    const product = await Product.findOne({ _id: req.params.id, ...shopDataScope(req) });
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    if (product.stockQuantity === null) return res.status(400).json({ message: 'Set an initial tracked stock quantity before making adjustments.' });
    if (req.body && req.body.expectedQuantity !== undefined && Number(req.body.expectedQuantity) !== product.stockQuantity) return res.status(409).json({ message: 'Stock changed. Refresh and try again.' });
    const updated = await Product.findOneAndUpdate({ _id: product._id, stockQuantity: { $gte: Math.max(0, -adjustment) } }, { $inc: { stockQuantity: adjustment } }, { new: true });
    if (!updated) return res.status(409).json({ message: 'This adjustment would make stock negative.' });
    const record = await InventoryAdjustment.create({ shopId: product.shopId, productId: product._id, previousQuantity: updated.stockQuantity - adjustment, adjustment, nextQuantity: updated.stockQuantity, reason, actorUserId: req.adminUser._id });
    await audit(req, 'inventory.adjusted', 'Product', product._id, { adjustment, reason });
    res.status(201).json({ inventory: { id: String(updated._id), stockQuantity: updated.stockQuantity }, adjustment: record });
  } catch (error) { next(error); }
});

module.exports = router;
