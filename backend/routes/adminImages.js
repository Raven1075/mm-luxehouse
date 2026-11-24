const express = require('express');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const ImageAsset = require('../models/ImageAsset');
const Product = require('../models/Product');
const { requirePermission, dataScope } = require('../middleware/adminAuth');

const router = express.Router();
const config = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    const error = new Error('Image storage is not configured yet. Add the Cloudinary environment variables to the backend.');
    error.status = 503;
    throw error;
  }
  return { cloud: CLOUDINARY_CLOUD_NAME, key: CLOUDINARY_API_KEY, secret: CLOUDINARY_API_SECRET };
};
const signature = (params, secret) => crypto.createHash('sha1').update(Object.keys(params).sort().map(key => `${key}=${params[key]}`).join('&') + secret).digest('hex');
const scope = req => dataScope(req);
const shopForCreate = req => req.adminUser.role === 'super_admin' && !req.shopId ? null : (req.shopId || null);
const cloudRequest = async (url, options) => {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || 'Cloud image storage could not complete the request.');
    error.status = response.status >= 500 ? 502 : 400;
    throw error;
  }
  return data;
};

router.get('/', requirePermission('products:read'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(60, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
    const filter = { ...scope(req) };
    if (req.query.q) filter.originalName = { $regex: String(req.query.q).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    if (req.query.resourceType === 'image') filter.$or = [{ resourceType: 'image' }, { resourceType: { $exists: false } }];
    else if (req.query.resourceType === 'video') filter.resourceType = 'video';
    const [images, total] = await Promise.all([
      ImageAsset.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      ImageAsset.countDocuments(filter)
    ]);
    res.json({ images, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

// Import existing media from the Cloudinary "Home" folder into MongoDB.
// Cloudinary returns both image and video resources from this folder endpoint.
router.post('/sync', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const cloud = config();
    const auth = `Basic ${Buffer.from(`${cloud.key}:${cloud.secret}`).toString('base64')}`;
    let cursor = null;
    let scanned = 0;
    let imported = 0;
    let updated = 0;
    let truncated = false;
    const maxAssets = 10000;
    const processAssets = async (resources, legacyFixedFolder = false) => {
      const operations = [];
      for (const asset of resources || []) {
        if (!['image', 'video'].includes(asset.resource_type) || !asset.secure_url || !asset.public_id) continue;
        // In Cloudinary's Home view, root assets have no asset_folder. In legacy
        // fixed-folder mode, folder paths are encoded in the public ID instead.
        const assetFolder = String(asset.asset_folder || '').trim();
        const publicId = String(asset.public_id);
        if (assetFolder && assetFolder !== 'Home') continue;
        if (legacyFixedFolder && publicId.includes('/') && !publicId.startsWith('Home/')) continue;
        const filter = { shopId: shopForCreate(req), publicId: asset.public_id };
        operations.push({ updateOne: { filter, update: { $set: {
          url: asset.secure_url, publicId: asset.public_id, resourceType: asset.resource_type,
          originalName: String(asset.display_name || asset.filename || asset.public_id.split('/').pop()).slice(0, 180),
          format: asset.format || '', bytes: asset.bytes || 0, width: asset.width || 0,
          height: asset.height || 0, duration: asset.duration || 0
        }, $setOnInsert: { uploadedBy: req.adminUser._id } }, upsert: true } });
        if (scanned + operations.length >= maxAssets) { truncated = true; break; }
      }
      if (!operations.length) return;
      const result = await ImageAsset.bulkWrite(operations, { ordered: false });
      const inserted = result.upsertedCount || 0;
      imported += inserted;
      updated += operations.length - inserted;
      scanned += operations.length;
    };

    // Dynamic-folder accounts can search the Home/root folder directly.
    try {
      do {
        const params = new URLSearchParams({ expression: '(asset_folder="" OR asset_folder="Home") AND (resource_type:image OR resource_type:video) AND type:upload', max_results: '500' });
        if (cursor) params.set('next_cursor', cursor);
        const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloud)}/resources/search?${params}`, { headers: { Authorization: auth } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const error = new Error(data?.error?.message || 'Cloudinary could not search the Home folder.');
          error.status = response.status;
          throw error;
        }
        await processAssets(data.resources);
        cursor = data.next_cursor || null;
      } while (cursor && scanned < maxAssets);
    } catch (error) {
      // Legacy fixed-folder accounts do not support asset_folder search. List
      // image and video resources separately, then keep only root-level public IDs.
      if (![400, 404].includes(error.status) || scanned) throw error;
      for (const resourceType of ['image', 'video']) {
        let legacyCursor = null;
        do {
          const params = new URLSearchParams({ max_results: '500' });
          if (legacyCursor) params.set('next_cursor', legacyCursor);
          const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloud)}/resources/${resourceType}/upload?${params}`, { headers: { Authorization: auth } });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const listError = new Error(data?.error?.message || `Cloudinary could not list ${resourceType} resources.`);
            listError.status = response.status === 401 || response.status === 403 ? 502 : 400;
            throw listError;
          }
          await processAssets((data.resources || []).map(asset => ({ ...asset, resource_type: resourceType })), true);
          legacyCursor = data.next_cursor || null;
        } while (legacyCursor && scanned < maxAssets);
        if (scanned >= maxAssets) { truncated = true; break; }
      }
    }
    res.json({ success: true, folder: 'Home', scanned, imported, updated, truncated });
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
    const cloud = config();
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = `mm-luxe-house/library/${crypto.randomUUID()}`;
    const params = { public_id: publicId, timestamp };
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: req.headers['content-type'] }), `image.${format}`);
    form.append('api_key', cloud.key);
    form.append('timestamp', String(timestamp));
    form.append('public_id', publicId);
    form.append('signature', signature(params, cloud.secret));
    const uploaded = await cloudRequest(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloud)}/image/upload`, { method: 'POST', body: form });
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
    const cloud = config();
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { public_id: asset.publicId, timestamp };
    const form = new FormData();
    form.append('public_id', asset.publicId);
    form.append('api_key', cloud.key);
    form.append('timestamp', String(timestamp));
    form.append('signature', signature(params, cloud.secret));
    const result = await cloudRequest(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloud)}/${asset.resourceType || 'image'}/destroy`, { method: 'POST', body: form });
    if (result.result !== 'ok' && result.result !== 'not found') return res.status(502).json({ message: 'Cloud storage did not confirm image deletion.' });
    await asset.deleteOne();
    res.json({ deleted: true });
  } catch (error) { next(error); }
});

module.exports = router;
