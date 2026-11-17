const express = require('express');
const mongoose = require('mongoose');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const Category = require('../models/Category');
const Product = require('../models/Product');
const { requirePermission, dataScope } = require('../middleware/adminAuth');
const { publicProduct } = require('../services/catalogue');
const { slugify } = require('../services/catalogueMigration');
const { audit } = require('../services/audit');

const router = express.Router();

function scope(req) {
  return dataScope(req);
}

function categoryScope(req) {
  if (req.adminUser.role === 'super_admin' && !req.shopId) return {};
  const shopId = req.shopId || null;
  return shopId ? { $or: [{ shopId }, { shopId: null }] } : { shopId: null };
}

function enrichCategories(categories) {
  const byId = new Map(categories.map(category => [String(category._id), category]));
  const pathFor = (category, visited = new Set()) => {
    const id = String(category._id);
    if (visited.has(id)) return [category.name];
    visited.add(id);
    const parent = category.parentId && byId.get(String(category.parentId));
    return parent ? [...pathFor(parent, visited), category.name] : [category.name];
  };
  return categories.map(category => {
    const path = pathFor(category);
    return { ...category, parentId: category.parentId ? String(category.parentId) : null, depth: path.length - 1, fullName: path.join(' › ') };
  });
}

function categorySlug(name, parent) {
  const localSlug = slugify(name);
  return parent ? `${parent.slug}-${localSlug}` : localSlug;
}

function text(value, max) {
  if (typeof value !== 'string') return null;
  const result = value.trim().replace(/\s+/g, ' ');
  return result && result.length <= max && !/["<>]/.test(result) ? result : null;
}

function descriptionText(value, max) {
  if (typeof value !== 'string') return null;
  const result = value.replace(/\r\n?/g, '\n').split('\n').map(line => line.replace(/[\t ]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return result.length <= max && !/[<>]/.test(result) ? result : null;
}

function values(value, max) {
  if (!Array.isArray(value) || !value.length || value.length > 20) return null;
  const result = [...new Set(value.map(item => text(item, max)))];
  return result.every(Boolean) ? result : null;
}

function productData(body) {
  const imageValues = Array.isArray(body.images) ? body.images : (body.image ? [body.image] : []);
  const images = [...new Set(imageValues.map(image => text(image, 1000)).filter(Boolean))];
  const variants = Array.isArray(body.variants) ? body.variants.map(variant => {
    const name = text(variant && variant.name, 80);
    const price = variant && variant.price !== undefined && variant.price !== null && variant.price !== '' ? Number(variant.price) : null;
    const salePrice = variant && variant.salePrice !== undefined && variant.salePrice !== null && variant.salePrice !== '' ? Number(variant.salePrice) : null;
    return { name, price, salePrice };
  }) : Array.isArray(body.models) && body.models.length ? body.models.map(name => ({ name: text(name, 80), price: null, salePrice: null })) : [];
  const colors = Array.isArray(body.colors) && body.colors.length ? values(body.colors, 40) : [];
  const suppliedColorImages = body.colorImages && typeof body.colorImages === 'object' && !Array.isArray(body.colorImages) ? body.colorImages : {};
  const colorImages = {};
  for (const [color, image] of Object.entries(suppliedColorImages)) {
    if (!colors?.includes(color)) continue;
    const safeImage = text(image, 1000);
    if (safeImage) colorImages[color] = safeImage;
  }
  const data = {
    name: text(body.name, 160),
    price: Number(body.price),
    salePrice: body.salePrice === undefined || body.salePrice === null || body.salePrice === '' ? null : Number(body.salePrice),
    tag: body.tag === undefined || body.tag === '' ? '' : text(body.tag, 80),
    image: images[0] || '',
    images,
    description: body.description === undefined || body.description === '' ? '' : descriptionText(body.description, 2000),
    keyFeatures: Array.isArray(body.keyFeatures) ? body.keyFeatures.map(item => typeof item === 'string' ? item.trim().slice(0, 240) : '').filter(Boolean).slice(0, 30) : [],
    colors,
    colorImages,
    variants,
    brand: body.brand === undefined || body.brand === '' ? '' : text(body.brand, 80),
    productType: body.productType === undefined && body.watchType === undefined || (body.productType ?? body.watchType) === '' ? '' : text(body.productType ?? body.watchType, 60),
    watchType: body.productType === undefined && body.watchType === undefined || (body.productType ?? body.watchType) === '' ? '' : text(body.productType ?? body.watchType, 60),
    gender: body.gender === undefined || body.gender === '' ? '' : text(body.gender, 40)
  };
  const validImage = image => /^https:\/\//i.test(image) || /^\/uploads\/products\/[a-f0-9-]+\.(?:jpg|png|webp)$/i.test(image);
  const variantsValid = variants.length <= 20 && variants.every(variant => variant.name &&
    (variant.price === null || (Number.isFinite(variant.price) && variant.price >= 0)) &&
    (variant.salePrice === null || (Number.isFinite(variant.salePrice) && variant.salePrice >= 0 && variant.salePrice < (variant.price ?? data.price)))) &&
    new Set(variants.map(variant => variant.name.toLowerCase())).size === variants.length;
  if (!data.name || !Number.isFinite(data.price) || data.price < 0 || data.salePrice !== null && (!Number.isFinite(data.salePrice) || data.salePrice < 0 || data.salePrice >= data.price) || data.tag === null || images.length < 1 || images.length > 15 || images.some(image => !validImage(image)) || data.description === null || colors === null || !variantsValid || data.brand === null || data.watchType === null || data.gender === null || Object.values(colorImages).some(image => !validImage(image) || !images.includes(image))) return null;
  ['available', 'isNew'].forEach(key => { if (body[key] !== undefined) data[key] = !!body[key]; });
  if (body.stockQuantity !== undefined) {
    const stockQuantity = body.stockQuantity === null || body.stockQuantity === '' ? null : Number(body.stockQuantity);
    if (stockQuantity !== null && (!Number.isInteger(stockQuantity) || stockQuantity < 0)) return null;
    data.stockQuantity = stockQuantity;
  }
  return data;
}

router.post('/products/images', requirePermission('products:manage'), express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), async (req, res, next) => {
  try {
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || !bytes.length) return res.status(400).json({ message: 'Choose a JPEG, PNG or WebP image.' });
    let extension;
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) extension = 'jpg';
    else if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) extension = 'png';
    else if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') extension = 'webp';
    else return res.status(400).json({ message: 'The file contents do not match a supported image.' });
    const createId = crypto.randomUUID || (() => crypto.randomBytes(16).toString('hex'));
    const filename = `${createId()}.${extension}`;
    const directory = path.resolve(__dirname, '../../frontend/uploads/products');
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, filename), bytes, { flag: 'wx' });
    res.status(201).json({ image: `/uploads/products/${filename}` });
  } catch (error) {
    if (['EACCES', 'EPERM', 'EROFS', 'ENOSPC'].includes(error.code)) return res.status(500).json({ message: 'The server could not save this image. Check that the product uploads folder is writable and has disk space.' });
    next(error);
  }
});

router.get('/categories', requirePermission('products:read'), async (req, res, next) => {
  try {
    const categoryTenant = { shopId: req.shopId || null };
    const starterCategories = ['Watches', 'Perfumes'];
    await Category.bulkWrite(starterCategories.map((name, index) => ({
      updateOne: { filter: { ...categoryTenant, slug: slugify(name) }, update: { $setOnInsert: { ...categoryTenant, parentId: null, name, slug: slugify(name), active: true, sortOrder: index } }, upsert: true }
    })), { ordered: false });
    const categories = await Category.find(categoryScope(req)).sort({ sortOrder: 1, name: 1 }).lean();
    const enrichedCategories = enrichCategories(categories).sort((a, b) => a.fullName.localeCompare(b.fullName));
    const enriched = await Promise.all(categories.map(async category => {
      const [productCount, archivedCount] = await Promise.all([
        Product.countDocuments({ ...categoryScope(req), categoryId: category._id, archived: { $ne: true } }),
        Product.countDocuments({ ...categoryScope(req), categoryId: category._id, archived: true })
      ]);
      return { ...enrichedCategories.find(row => String(row._id) === String(category._id)), productCount, archivedCount,
        childCount: categories.filter(child => String(child.parentId || '') === String(category._id)).length };
    }));
    res.json({ categories: enriched });
  } catch (error) { next(error); }
});

router.post('/categories', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const name = text(req.body && req.body.name, 80);
    if (!name) return res.status(400).json({ message: 'Provide a valid category name.' });
    const parentId = req.body.parentId || null;
    let parent = null;
    if (parentId) {
      if (!mongoose.isValidObjectId(parentId)) return res.status(400).json({ message: 'Choose a valid parent category.' });
      parent = await Category.findOne({ _id: parentId, ...categoryScope(req) }).lean();
      if (!parent) return res.status(400).json({ message: 'Choose a parent category available to this shop.' });
      if (!parent.active) return res.status(400).json({ message: 'Make the parent category visible before adding a subcategory.' });
    }
    const slug = categorySlug(name, parent);
    if (!slug) return res.status(400).json({ message: 'Use letters or numbers in the category name.' });
    if (await Category.exists({ ...scope(req), slug })) return res.status(409).json({ message: 'A category with that name already exists.' });
    const category = await Category.create({ ...scope(req), parentId: parent?._id || null, name, slug, sortOrder: Number(req.body.sortOrder) || 0 });
    await audit(req, 'category.created', 'Category', category._id, { name: category.name });
    const savedCategories = await Category.find(categoryScope(req)).lean();
    res.status(201).json({ category: enrichCategories(savedCategories).find(row => String(row._id) === String(category._id)) });
  } catch (error) { next(error); }
});

router.put('/categories/order', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (ids.length > 100) return res.status(400).json({ message: 'Too many categories to reorder.' });
    const categories = await Category.find({ _id: { $in: ids }, ...categoryScope(req) }).select('_id').lean();
    if (categories.length !== ids.length) return res.status(400).json({ message: 'One or more categories are invalid.' });
    await Promise.all(ids.map((id, sortOrder) => Category.updateOne({ _id: id, ...categoryScope(req) }, { $set: { sortOrder } })));
    res.json({ reordered: ids.length });
  } catch (error) { next(error); }
});

router.delete('/categories/:id', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const category = await Category.findOne({ _id: req.params.id, ...categoryScope(req) });
    if (!category) return res.status(404).json({ message: 'Category not found.' });
    if (await Product.exists({ categoryId: category._id, ...scope(req) })) return res.status(409).json({ message: 'Move or delete this category’s products before deleting it.' });
    if (await Category.exists({ parentId: category._id, ...categoryScope(req) })) return res.status(409).json({ message: 'Move or delete this category’s subcategories before deleting it.' });
    await category.deleteOne();
    await audit(req, 'category.deleted', 'Category', category._id, { name: category.name });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.patch('/categories/:id', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const category = await Category.findOne({ _id: req.params.id, ...categoryScope(req) });
    if (!category) return res.status(404).json({ message: 'Category not found.' });
    if (req.body.name !== undefined) {
      const name = text(req.body.name, 80);
      if (!name) return res.status(400).json({ message: 'Provide a valid category name.' });
      const parent = category.parentId ? await Category.findOne({ _id: category.parentId, ...categoryScope(req) }).lean() : null;
      const slug = categorySlug(name, parent);
      if (await Category.exists({ ...scope(req), slug, _id: { $ne: category._id } })) return res.status(409).json({ message: 'A category with that name already exists here.' });
      category.name = name; category.slug = slug;
    }
    if (req.body.active !== undefined) category.active = !!req.body.active;
    if (req.body.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) category.sortOrder = Number(req.body.sortOrder);
    await category.save();
    await audit(req, 'category.updated', 'Category', category._id, { name: category.name });
    res.json({ category });
  } catch (error) { next(error); }
});

router.get('/products', requirePermission('products:read'), async (req, res, next) => {
  try {
    const filter = scope(req);
    if (req.query.status === 'archived') filter.archived = true;
    else if (req.query.status !== 'all') filter.archived = { $ne: true };
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (q) filter.$or = [{ name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }, { description: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
    if (req.query.categoryId) filter.categoryId = req.query.categoryId;
    if (req.query.available !== undefined) filter.available = req.query.available === 'true';
    if (req.query.stock === 'out') filter.stockQuantity = 0;
    if (req.query.stock === 'low') filter.stockQuantity = { $gt: 0, $lte: 5 };
    if (req.query.stock === 'tracked') filter.stockQuantity = { $ne: null };
    const page = Math.max(1, parseInt(req.query.page, 10) || 1), limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const sort = req.query.sort === 'price' ? { price: 1 } : { legacyId: 1 };
    const [products, total] = await Promise.all([Product.find(filter).populate('categoryId', 'name').sort(sort).skip((page - 1) * limit).limit(limit).lean(), Product.countDocuments(filter)]);
    const categoryRows = enrichCategories(await Category.find(categoryScope(req)).lean());
    const pathById = new Map(categoryRows.map(category => [String(category._id), category.fullName]));
    res.json({ products: products.map(product => ({ ...publicProduct(product), _id: product._id, categoryId: product.categoryId?._id, categoryPath: pathById.get(String(product.categoryId?._id)) || product.categoryId?.name || '', categoryActive: product.categoryId?.active !== false, archived: !!product.archived })), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

router.get('/products/:id', requirePermission('products:read'), async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, ...scope(req) }).populate('categoryId', 'name active').lean();
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    const categoryRows = enrichCategories(await Category.find(categoryScope(req)).lean());
    const selectedCategory = categoryRows.find(category => String(category._id) === String(product.categoryId?._id));
    res.json({ product: {
      ...publicProduct(product), price: product.price, salePrice: product.salePrice,
      variants: (product.variants?.length ? product.variants : (product.models || []).map(name => ({ name, price: null, salePrice: null }))).map(variant => ({ name: variant.name, price: variant.price ?? null, salePrice: variant.salePrice ?? null })),
      _id: product._id, categoryId: product.categoryId?._id,
      categoryPath: selectedCategory?.fullName || product.categoryId?.name || '',
      categoryActive: product.categoryId?.active !== false, archived: !!product.archived,
      stockQuantity: product.stockQuantity, updatedAt: product.updatedAt
    } });
  } catch (error) { next(error); }
});

router.post('/products', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const data = productData(req.body || {});
    const category = await Category.findOne({ _id: req.body && req.body.categoryId, ...categoryScope(req) }).lean();
    if (!data) return res.status(400).json({ message: 'Check the product name, price, image links, sale price, and option prices.' });
    if (!category) return res.status(400).json({ message: 'The selected category is no longer available. Refresh the category list and choose again.' });
    if (!category.active) return res.status(400).json({ message: 'The selected category is hidden. Make it visible before adding products.' });
    const lastProduct = await Product.findOne(scope(req)).sort({ legacyId: -1 }).lean();
    const product = await Product.create({ ...scope(req), ...data, categoryId: category._id, slug: slugify(data.name), legacyId: lastProduct ? lastProduct.legacyId + 1 : 1 });
    await audit(req, 'product.created', 'Product', product._id, { name: product.name });
    const populated = await product.populate('categoryId', 'name');
    res.status(201).json({ product: { ...publicProduct(populated), _id: product._id, categoryId: category._id } });
  } catch (error) { next(error); }
});

router.patch('/products/:id', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, ...scope(req) });
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    const data = productData({ ...product.toObject(), ...(req.body || {}) });
    const categoryId = req.body && req.body.categoryId === undefined ? product.categoryId : req.body.categoryId;
    const category = await Category.findOne({ _id: categoryId, ...categoryScope(req) }).lean();
    if (!data) return res.status(400).json({ message: 'Check the product name, price, image links, sale price, and option prices.' });
    if (!category) return res.status(400).json({ message: 'The selected category is no longer available. Refresh the category list and choose again.' });
    if (!category.active) return res.status(400).json({ message: 'The selected category is hidden. Make it visible before saving products.' });
    product.set({ ...data, categoryId: category._id, slug: slugify(data.name) });
    await product.save();
    await audit(req, 'product.updated', 'Product', product._id, { name: product.name });
    const populated = await product.populate('categoryId', 'name');
    res.json({ product: { ...publicProduct(populated), _id: product._id, categoryActive: populated.categoryId?.active !== false, archived: !!product.archived, updatedAt: product.updatedAt } });
  } catch (error) { next(error); }
});

router.post('/products/:id/:action', requirePermission('products:manage'), async (req, res, next) => {
  try {
    if (!['archive', 'restore'].includes(req.params.action)) return res.status(404).json({ message: 'Not found.' });
    const archived = req.params.action === 'archive';
    const product = await Product.findOneAndUpdate({ _id: req.params.id, ...scope(req) }, { $set: { archived } }, { new: true });
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    await audit(req, archived ? 'product.archived' : 'product.restored', 'Product', product._id, { name: product.name });
    res.json({ product: { ...publicProduct(product), _id: product._id, archived } });
  } catch (error) { next(error); }
});

router.post('/products/bulk', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const action = req.body?.action;
    if (!ids.length || ids.length > 100 || !['available', 'unavailable', 'archive', 'restore'].includes(action)) return res.status(400).json({ message: 'Choose up to 100 products and a valid action.' });
    const field = ['archive', 'restore'].includes(action) ? { archived: action === 'archive' } : { available: action === 'available' };
    const result = await Product.updateMany({ _id: { $in: ids }, ...scope(req) }, { $set: field });
    await audit(req, 'products.bulk_updated', 'Product', '', { action, modified: result.modifiedCount });
    res.json({ modified: result.modifiedCount });
  } catch (error) { next(error); }
});

module.exports = router;
