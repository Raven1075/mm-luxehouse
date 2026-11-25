const express = require('express');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const ImageAsset = require('../models/ImageAsset');
const Product = require('../models/Product');
const { requirePermission, dataScope } = require('../middleware/adminAuth');
const { getCloudinaryConfig, cloudinarySignature, cloudinaryRequest, syncCloudinaryAssets } = require('../services/cloudinaryLibrary');

const router = express.Router();
const scope = req => dataScope(req);
const shopForCreate = req => req.adminUser.role === 'super_admin' && !req.shopId ? null : (req.shopId || null);
router.get('/status', requirePermission('products:read'), async (req, res) => {
  try {
    getCloudinaryConfig();
    res.json({ configured: true, database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable' });
  } catch (error) {
    res.status(error.status || 503).json({ configured: false, missing: error.missing || [], message: error.message, database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable' });
  }
});

router.get('/', requirePermission('products:read'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(60, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
    const filter = req.shopId
      ? { $or: [{ shopId: req.shopId }, { shopId: null }] }
      : { ...scope(req) };
    if (req.query.q) filter.originalName = { $regex: String(req.query.q).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    if (req.query.resourceType === 'image') filter.$and = [...(filter.$and || []), { $or: [{ resourceType: 'image' }, { resourceType: { $exists: false } }] }];
    else if (req.query.resourceType === 'video') filter.resourceType = 'video';
    // Always use a unique secondary key: sorting only by createdAt can make
    // records with identical timestamps move between pages, causing skipped or
    // duplicated images while the admin picker walks the library.
    const sortModes = {
      newest: { createdAt: -1, _id: -1 },
      oldest: { createdAt: 1, _id: 1 },
      name_asc: { originalName: 1, _id: 1 },
      name_desc: { originalName: -1, _id: -1 },
      largest: { bytes: -1, _id: -1 },
      smallest: { bytes: 1, _id: 1 }
    };
    const sort = sortModes[String(req.query.sort || 'newest')] || sortModes.newest;
    const [images, total] = await Promise.all([
      ImageAsset.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      ImageAsset.countDocuments(filter)
    ]);
    res.json({ images, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

// Import or refresh all Cloudinary assets into the MongoDB-backed library.
router.post('/sync', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const result = await syncCloudinaryAssets({ shopId: shopForCreate(req), uploadedBy: req.adminUser._id });
    res.json({ success: true, scope: 'all-folders', ...result });
  } catch (error) { next(error); }
});

router.post('/upload', requirePermission('products:manage'), express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '10mb' }), async (req, res, next) => {
  try {
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || !bytes.length) return res.status(400).json({ message: 'Choose a JPEG, PNG or WebP image.' });
    let format;
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) format = 'jpg';
    else if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) format = 'png';
    else if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') format = 'webp';
    else return res.status(400).json({ message: 'The file contents do not match a supported image.' });
    const cloud = getCloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = `mm-luxe-house/library/${crypto.randomUUID()}`;
    const params = { public_id: publicId, timestamp };
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: req.headers['content-type'] }), `image.${format}`);
    form.append('api_key', cloud.key);
    form.append('timestamp', String(timestamp));
    form.append('public_id', publicId);
    form.append('signature', cloudinarySignature(params, cloud.secret));
    const uploaded = await cloudinaryRequest(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloud)}/image/upload`, { method: 'POST', body: form });
    const asset = await ImageAsset.create({
      shopId: shopForCreate(req), url: uploaded.secure_url, publicId: uploaded.public_id,
      originalName: String(req.query.name || req.headers['x-file-name'] || 'Image').slice(0, 180),
      format: uploaded.format || format, bytes: uploaded.bytes || bytes.length,
      width: uploaded.width || 0, height: uploaded.height || 0,
      uploadedBy: req.adminUser._id
    });
    res.status(201).json({ image: asset });
  } catch (error) { next(error); }
});

router.delete('/:id', requirePermission('products:manage'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Image not found.' });
    const asset = await ImageAsset.findOne({ _id: req.params.id, ...scope(req) });
    if (!asset) return res.status(404).json({ message: 'Image not found.' });
    const candidates = await Product.find({ ...scope(req), $or: [{ image: asset.url }, { images: asset.url }, { videos: asset.url }] }).select('_id').limit(1).lean();
    if (candidates.length) return res.status(409).json({ message: 'This media is used by a product. Remove it from the product first.' });
    const colorUse = await Product.find({ ...scope(req) }).select('colorImages').lean();
    if (colorUse.some(product => Object.values(product.colorImages || {}).includes(asset.url))) return res.status(409).json({ message: 'This image is used as a product colour image. Remove it from the product first.' });
    const cloud = getCloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { public_id: asset.publicId, timestamp };
    const form = new FormData();
    form.append('public_id', asset.publicId);
    form.append('api_key', cloud.key);
    form.append('timestamp', String(timestamp));
    form.append('signature', cloudinarySignature(params, cloud.secret));
    const result = await cloudinaryRequest(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloud)}/${asset.resourceType || 'image'}/destroy`, { method: 'POST', body: form });
    if (result.result !== 'ok' && result.result !== 'not found') return res.status(502).json({ message: 'Cloud storage did not confirm image deletion.' });
    await asset.deleteOne();
    res.json({ deleted: true });
  } catch (error) { next(error); }
});

module.exports = router;
