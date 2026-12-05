const crypto = require('node:crypto');
const ImageAsset = require('../models/ImageAsset');

function getCloudinaryConfig() {
  const clean = value => String(value || '').trim().replace(/^['"]|['"]$/g, '');
  let cloud = clean(process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_NAME);
  let key = clean(process.env.CLOUDINARY_API_KEY);
  let secret = clean(process.env.CLOUDINARY_API_SECRET);

  // Render deployments sometimes use Cloudinary's single standard CLOUDINARY_URL
  // instead of the three split variables. Support both configuration styles.
  const cloudinaryUrl = clean(process.env.CLOUDINARY_URL);
  if ((!cloud || !key || !secret) && cloudinaryUrl) {
    try {
      const parsed = new URL(cloudinaryUrl);
      if (parsed.protocol === 'cloudinary:') {
        cloud = cloud || parsed.hostname;
        key = key || decodeURIComponent(parsed.username);
        secret = secret || decodeURIComponent(parsed.password);
      }
    } catch (_) { /* Report the missing/invalid configuration below. */ }
  }

  const missing = [];
  if (!cloud) missing.push('CLOUDINARY_CLOUD_NAME (or CLOUDINARY_URL)');
  if (!key) missing.push('CLOUDINARY_API_KEY (or CLOUDINARY_URL)');
  if (!secret) missing.push('CLOUDINARY_API_SECRET (or CLOUDINARY_URL)');
  if (missing.length) {
    const error = new Error(`Cloudinary is not configured on this backend. Missing: ${missing.join(', ')}. Add the values to the Render backend service and redeploy.`);
    error.status = 503;
    error.code = 'CLOUDINARY_CONFIG_MISSING';
    error.missing = missing;
    throw error;
  }
  return { cloud, key, secret };
}

function cloudinarySignature(params, secret) {
  const serialized = Object.keys(params).sort().map(key => `${key}=${params[key]}`).join('&');
  return crypto.createHash('sha1').update(serialized + secret).digest('hex');
}

async function cloudinaryRequest(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || 'Cloudinary could not complete the request.');
    error.status = response.status === 401 || response.status === 403 ? 502 : (response.status >= 500 ? 502 : 400);
    throw error;
  }
  return data;
}

async function syncCloudinaryAssets({ shopId = null, uploadedBy = null, maxAssets = 100000 } = {}) {
  const cloud = getCloudinaryConfig();
  const auth = `Basic ${Buffer.from(`${cloud.key}:${cloud.secret}`).toString('base64')}`;
  const base = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloud)}`;
  const stats = { scanned: 0, imported: 0, updated: 0, truncated: false };

  const saveResources = async (resources = []) => {
    const remaining = maxAssets - stats.scanned;
    const batch = resources.slice(0, Math.max(0, remaining));
    if (resources.length > batch.length) stats.truncated = true;
    const operations = batch.filter(asset =>
      ['image', 'video'].includes(asset.resource_type) && asset.secure_url && asset.public_id
    ).map(asset => ({
      updateOne: {
        filter: { shopId, publicId: asset.public_id },
        update: {
          $set: {
            url: asset.secure_url,
            publicId: asset.public_id,
            resourceType: asset.resource_type,
            originalName: String(asset.display_name || asset.filename || asset.public_id.split('/').pop()).slice(0, 180),
            format: asset.format || '',
            bytes: asset.bytes || 0,
            width: asset.width || 0,
            height: asset.height || 0,
            duration: asset.duration || 0
          },
          ...(uploadedBy ? { $setOnInsert: { uploadedBy } } : {})
        },
        upsert: true
      }
    }));
    stats.scanned += batch.length;
    if (!operations.length) return;
    const result = await ImageAsset.bulkWrite(operations, { ordered: false });
    const inserted = result.upsertedCount || 0;
    stats.imported += inserted;
    stats.updated += operations.length - inserted;
  };

  // Search API includes assets in every folder, including nested public IDs.
  // If Search API is unavailable on an older account, fall back to the
  // resource-list endpoints, which also paginate through every folder.
  try {
    let cursor = null;
    do {
      const params = new URLSearchParams({
        expression: 'type:upload AND (resource_type:image OR resource_type:video)',
        max_results: '500'
      });
      if (cursor) params.set('next_cursor', cursor);
      const response = await fetch(`${base}/resources/search?${params}`, { headers: { Authorization: auth } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data?.error?.message || 'Cloudinary asset search failed.');
        error.status = response.status;
        throw error;
      }
      await saveResources(data.resources || []);
      cursor = data.next_cursor || null;
    } while (cursor && stats.scanned < maxAssets && !stats.truncated);
  } catch (error) {
    if (![400, 404, 405].includes(error.status) || stats.scanned > 0) throw error;
    for (const resourceType of ['image', 'video']) {
      let cursor = null;
      do {
        const params = new URLSearchParams({ max_results: '500' });
        if (cursor) params.set('next_cursor', cursor);
        const response = await fetch(`${base}/resources/${resourceType}/upload?${params}`, { headers: { Authorization: auth } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const listError = new Error(data?.error?.message || `Cloudinary could not list ${resourceType} assets.`);
          listError.status = response.status === 401 || response.status === 403 ? 502 : 400;
          throw listError;
        }
        await saveResources((data.resources || []).map(asset => ({ ...asset, resource_type: resourceType })));
        cursor = data.next_cursor || null;
      } while (cursor && stats.scanned < maxAssets && !stats.truncated);
      if (stats.scanned >= maxAssets || stats.truncated) break;
    }
  }
  if (stats.scanned >= maxAssets) stats.truncated = true;
  return stats;
}

module.exports = { getCloudinaryConfig, cloudinarySignature, cloudinaryRequest, syncCloudinaryAssets };
