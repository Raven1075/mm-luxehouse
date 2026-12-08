const express = require('express');
const { generateProductSku } = require('../services/productSku');
const mongoose = require('mongoose');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { parse } = require('node:querystring');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const Product = require('../models/Product');
const { requirePermission, dataScope } = require('../middleware/adminAuth');
const { normaliseKeyFeatures, publicProduct } = require('../services/catalogue');
const { slugify } = require('../services/catalogueMigration');
const { audit } = require('../services/audit');
const { invalidateStorefrontCatalogue } = require('../services/cache');

const router = express.Router();

// Keep public catalogue cache coherent after product/category changes.
router.use((req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  res.on('finish', () => { if (res.statusCode >= 200 && res.statusCode < 300) void invalidateStorefrontCatalogue(); });
  next();
});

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

function categoryAttributes(input) {
  if (!Array.isArray(input) || input.length > 30) return null;
  const keys = new Set(), result = [];
  for (const item of input) {
    const key = typeof item?.key === 'string' ? item.key.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_|_$/g, '') : '';
    const label = text(item?.label, 80), type = ['select', 'text', 'number'].includes(item?.type) ? item.type : 'select';
    const options = item?.options === undefined ? [] : (Array.isArray(item.options) && item.options.length ? values(item.options, 80) : []);
    if (!key || key.length > 60 || keys.has(key) || !label || options === null || item?.options !== undefined && !Array.isArray(item.options) || type === 'select' && !options.length) return null;
    keys.add(key); result.push({ key, label, type, options, required: !!item.required, unit: text(item.unit || '', 20) || '' });
  }
  return result;
}
function productAttributes(input, definitions) {
  const supplied = input && typeof input === 'object' && !Array.isArray(input) ? input : {}, result = {};
  for (const definition of definitions || []) {
    const raw = supplied[definition.key], value = raw == null ? '' : String(raw).trim();
    if (!value) { if (definition.required) return null; continue; }
    if (value.length > 120 || /[<>]/.test(value)) return null;
    if (definition.key === 'watch_type') {
      const selected = [...new Set(value.split(/[,;|]/).map(item => item.trim()).filter(Boolean))];
      if (!selected.length || selected.some(item => !(definition.options || []).includes(item))) return null;
      result[definition.key] = selected.join(', ');
      continue;
    }
    if (definition.type === 'select' && !(definition.options || []).includes(value) || definition.type === 'number' && !Number.isFinite(Number(value))) return null;
    result[definition.key] = definition.type === 'number' ? Number(value) : value;
  }
  return result;
}

function productData(body) {
  const imageValues = Array.isArray(body.images) ? body.images : (body.image ? [body.image] : []);
  const images = [...new Set(imageValues.map(image => text(image, 1000)).filter(Boolean))];
  const variants = Array.isArray(body.variants) ? body.variants.map(variant => {
    const name = text(variant && variant.name, 80);
    const price = variant && variant.price !== undefined && variant.price !== null && variant.price !== '' ? Number(variant.price) : null;
    const salePrice = variant && variant.salePrice !== undefined && variant.salePrice !== null && variant.salePrice !== '' ? Number(variant.salePrice) : null;
    const id = variant && mongoose.isObjectIdOrHexString(variant._id || variant.id) ? String(variant._id || variant.id) : null;
    return { ...(id ? { _id: id } : {}), name, price, salePrice };
  }) : Array.isArray(body.models) && body.models.length ? body.models.map(name => ({ name: text(name, 80), price: null, salePrice: null })) : [];
  const colors = Array.isArray(body.colors) && body.colors.length ? values(body.colors, 40) : [];
  const suppliedColorImages = body.colorImages && typeof body.colorImages === 'object' && !Array.isArray(body.colorImages) ? body.colorImages : {};
  const colorImages = {};
  for (const [color, image] of Object.entries(suppliedColorImages)) {
    if (!colors?.includes(color)) continue;
    const safeImage = text(image, 1000);
    if (safeImage) colorImages[color] = safeImage;
  }
  const suppliedCustomLabels = Array.isArray(body.customLabels) ? body.customLabels : [];
  const cleanedCustomLabels = suppliedCustomLabels.map(value => text(value, 40));
  if (suppliedCustomLabels.length > 8 || cleanedCustomLabels.some(value => !value)) return null;
  const selectedLabels = Array.isArray(body.labels) ? [...new Set(body.labels.map(value => String(value).trim().toLowerCase()).filter(value => ['best_selling', 'new', 'limited', 'hot_deals'].includes(value)))].slice(0, 4) : [];
  const labelText = { best_selling: 'Best Sellers', new: 'New', limited: 'Limited', hot_deals: 'Hot Deals' };
  const selectedLabelNames = new Set(selectedLabels.map(label => labelText[label].toLowerCase()));
  const data = {
    name: text(body.name, 160),
    slug: body.slug === undefined || body.slug === '' ? '' : (text(body.slug, 120) ? slugify(text(body.slug, 120)) : null),
    seoTitle: body.seoTitle === undefined ? undefined : text(body.seoTitle, 70),
    metaDescription: body.metaDescription === undefined ? undefined : text(body.metaDescription, 170),
    focusKeyword: body.focusKeyword === undefined ? undefined : text(body.focusKeyword, 100),
    secondaryKeywords: body.secondaryKeywords === undefined ? undefined : (Array.isArray(body.secondaryKeywords) && body.secondaryKeywords.length <= 12 ? [...new Set(body.secondaryKeywords.map(item => text(item, 100)))].filter(Boolean) : null),
    seoDescription: body.seoDescription === undefined ? undefined : text(body.seoDescription, 500),
    imageAltText: body.imageAltText === undefined ? undefined : text(body.imageAltText, 180),
    // `price` is the persisted regular/reference price. Accept regularPrice as
    // the clearer API name too, while retaining existing admin integrations.
    price: Number(body.regularPrice ?? body.price),
    salePrice: body.salePrice === undefined || body.salePrice === null || body.salePrice === '' ? null : Number(body.salePrice),
    tag: body.tag === undefined || body.tag === '' ? '' : text(body.tag, 80),
    labels: selectedLabels,
    customLabels: [...new Map(cleanedCustomLabels.filter(value => !selectedLabelNames.has(value.toLowerCase())).map(value => [value.toLowerCase(), value])).values()],
    image: images[0] || '',
    images,
    videos: Array.isArray(body.videos) ? [...new Set(body.videos.map(video => text(video, 1000)).filter(Boolean))] : [],
    description: body.description === undefined || body.description === '' ? '' : descriptionText(body.description, 2000),
    keyFeatures: normaliseKeyFeatures(body.keyFeatures),
    colors,
    colorImages,
    variants,
    variationsEnabled: body.variationsEnabled === undefined ? false : !!body.variationsEnabled,
    defaultVariantId: body.defaultVariantId && mongoose.isObjectIdOrHexString(body.defaultVariantId) ? String(body.defaultVariantId) : null,
    defaultVariantName: body.defaultVariantName === undefined || body.defaultVariantName === '' ? '' : text(body.defaultVariantName, 80),
    brand: body.brand === undefined || body.brand === '' ? '' : text(body.brand, 80),
    brandId: body.brandId || null,
    productType: body.productType === undefined && body.watchType === undefined || (body.productType ?? body.watchType) === '' ? '' : text(body.productType ?? body.watchType, 120),
    watchType: body.productType === undefined && body.watchType === undefined || (body.productType ?? body.watchType) === '' ? '' : text(body.productType ?? body.watchType, 120),
    gender: body.gender === undefined || body.gender === '' ? '' : text(body.gender, 40),
    // Category-specific fields (including watch measurements) are validated below
    // against the selected category before being saved.
    attributes: body.attributes
  };
  const validImage = image => /^https:\/\//i.test(image) || /^\/uploads\/products\/[a-f0-9-]+\.(?:jpg|png|webp)$/i.test(image);
  const validVideo = video => /^https:\/\//i.test(video) || /^\/uploads\/products\/[a-f0-9-]+\.(?:mp4|webm)$/i.test(video);
  const variantsValid = variants.length <= 20 && variants.every(variant => variant.name &&
    (variant.price === null || (Number.isFinite(variant.price) && variant.price >= 0)) &&
    (variant.salePrice === null || (Number.isFinite(variant.salePrice) && variant.salePrice >= 0 && variant.salePrice <= (variant.price ?? data.price)))) &&
    new Set(variants.map(variant => variant.name.toLowerCase())).size === variants.length;
  if (!data.name || data.slug === null || data.seoTitle === null || data.metaDescription === null || data.focusKeyword === null || data.secondaryKeywords === null || data.seoDescription === null || data.imageAltText === null || !Number.isFinite(data.price) || data.price < 0 || data.salePrice !== null && (!Number.isFinite(data.salePrice) || data.salePrice < 0 || data.salePrice > data.price) || data.tag === null || images.length < 1 || images.length > 15 || images.some(image => !validImage(image)) || data.videos.length > 3 || data.videos.some(video => !validVideo(video)) || data.description === null || colors === null || !variantsValid || (data.variationsEnabled && !variants.length) || (data.defaultVariantId && !variants.some(variant => String(variant._id || '') === data.defaultVariantId)) || (data.defaultVariantName && !variants.some(variant => variant.name === data.defaultVariantName)) || data.brand === null || data.watchType === null || data.gender === null || Object.values(colorImages).some(image => !validImage(image) || !images.includes(image))) return null;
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

router.post('/products/videos', requirePermission('products:manage'), express.raw({ type: ['video/mp4', 'video/webm'], limit: '30mb' }), async (req, res, next) => {
  try {
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || !bytes.length) return res.status(400).json({ message: 'Choose an MP4 or WebM video.' });
    const extension = req.headers['content-type'] === 'video/webm' ? 'webm' : 'mp4';
    if (extension === 'webm' ? !bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) : !bytes.subarray(4, 8).equals(Buffer.from('ftyp'))) return res.status(400).json({ message: 'The file contents do not match a supported video.' });
    const filename = `${(crypto.randomUUID || (() => crypto.randomBytes(16).toString('hex')))()}.${extension}`;
    const directory = path.resolve(__dirname, '../../frontend/uploads/products');
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, filename), bytes, { flag: 'wx' });
    res.status(201).json({ video: `/uploads/products/${filename}` });
  } catch (error) { next(error); }
});

router.get('/products/import-template.csv', requirePermission('products:manage'), (req, res) => {
  const headers = [
    'SKU', 'Database product ID', 'name', 'category', 'price', 'salePrice', 'image', 'images', 'videos',
    'description', 'keyFeatures', 'colors', 'variants', 'stockQuantity', 'brand', 'audience', 'productType',
    'attributesJson', 'available', 'isNew', 'slug', 'seoTitle', 'metaDescription', 'focusKeyword',
    'secondaryKeywords', 'seoDescription', 'imageAltText'
  ];
  const examples = [
    ['','', 'Example automatic watch', 'Watches', '4500', '', 'https://example.com/replace-with-watch-image.jpg', '', '', 'Replace this example with your product description.', 'Automatic movement|Stainless steel case', 'Black|Silver', 'Standard', '10', 'Example brand', 'Unisex', 'Automatic', '{"watch_type":"Automatic","case_diameter":"40","band_width":"20"}', 'true', 'false', 'example-automatic-watch', 'Example Automatic Watch | M&M Luxe House', 'Shop this automatic watch at M&M Luxe House. Replace with an accurate product-specific description.', 'automatic watch', 'watch, timepiece, wristwatch, automatic watch, stainless steel watch', 'Example automatic timepiece with a stainless steel case. Replace with accurate product details.', 'Automatic watch with stainless steel case and black dial'],
    ['','', 'Example perfume', 'Perfumes', '3500', '', 'https://example.com/replace-with-perfume-image.jpg', '', '', 'Replace this example with your product description.', 'Long lasting|Woody notes', '', '100ml', '10', 'Example fragrance', 'Unisex', 'Eau de parfum', '{"fragrance_type":"Eau de parfum","concentration":"15–20%","fragrance_volume":"100","scent_family":"Woody"}', 'true', 'false', 'example-woody-perfume', 'Example Woody Perfume | M&M Luxe House', 'Shop this fragrance at M&M Luxe House. Replace with an accurate product-specific description.', 'woody perfume', 'perfume, fragrance, eau de parfum, woody fragrance, unisex perfume', 'Example woody fragrance. Replace with accurate scent notes and product details.', 'Example perfume bottle with woody fragrance']
  ];
  const csv = [headers, ...examples].map(row => row.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="mm-luxe-product-import-template.csv"');
  res.send(`\uFEFF${csv}\r\n`);
});

function parseImportCsv(input) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted && char === '"' && input[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quotation mark.');
  if (cell || row.length) { row.push(cell); if (row.some(value => value.trim())) rows.push(row); }
  return rows;
}

function importList(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) { try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; } catch {} }
  return raw.split(/[|,;\r\n]+/).map(item => item.trim()).filter(Boolean);
}
function importJson(value, fallback) {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { throw new Error('A JSON column contains invalid JSON.'); }
}
function importBoolean(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const normal = String(value).trim().toLowerCase();
  if (['true','1','yes','available','published'].includes(normal)) return true;
  if (['false','0','no','unavailable','hidden'].includes(normal)) return false;
  throw new Error(`Invalid boolean value: ${value}. Use true or false.`);
}

router.post('/products/import', requirePermission('products:manage'), express.text({ type: ['text/csv', 'text/plain'], limit: '2mb' }), async (req, res, next) => {
  try {
    const input = String(req.body?.csv || req.body || '').replace(/^\uFEFF/, '');
    if (!input.trim()) return res.status(400).json({ message: 'The import file is empty.' });
    let rows;
    try { rows = parseImportCsv(input); } catch (error) { return res.status(400).json({ message: error.message }); }
    if (!rows.length) return res.status(400).json({ message: 'The import file is empty.' });
    const canonical = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const aliases = {
      databaseproductid: 'productId', productid: 'productId', id: 'productId',
      sku: 'sku', legacyproductnumber: 'legacyId', legacyid: 'legacyId',
      productname: 'name', name: 'name', category: 'category', brand: 'brand', audience: 'audience',
      producttype: 'productType', watchtype: 'productType', regularprice: 'price', price: 'price',
      saleprice: 'salePrice', stockquantity: 'stockQuantity', available: 'available', archived: 'archived',
      newarrival: 'isNew', isnew: 'isNew', tag: 'tag', labels: 'labels', customlabels: 'customLabels',
      description: 'description', keyfeatures: 'keyFeatures', colours: 'colors', colors: 'colors',
      variants: 'variants', images: 'images', videos: 'videos', mainimage: 'image', image: 'image',
      productattributes: 'attributesJson', attributesjson: 'attributesJson', urlslug: 'slug', slug: 'slug',
      seoslug: 'slug', seotitle: 'seoTitle', metadescription: 'metaDescription', focuskeyword: 'focusKeyword',
      secondarykeywords: 'secondaryKeywords', seodescription: 'seoDescription', imagealttext: 'imageAltText',
      canonicalpath: 'canonicalPath', createdat: 'createdAt', updatedat: 'updatedAt', sellingprice: 'sellingPrice'
    };
    const rawHeaders = rows.shift().map(value => value.trim());
    if (rawHeaders.some(header => !header)) return res.status(400).json({ message: 'The import file contains a blank column heading.' });
    const keys = rawHeaders.map(value => aliases[canonical(value)] || '');
    if (keys.some((key, index) => !key && rawHeaders[index])) return res.status(400).json({ message: `Unsupported import column: ${rawHeaders[keys.findIndex(key => !key)]}. Download the latest import template or use the product export.` });
    if (new Set(keys.filter(Boolean)).size !== keys.filter(Boolean).length) return res.status(400).json({ message: 'The file contains duplicate columns that map to the same field. Keep only one version of each column.' });
    if (rows.length > 200) return res.status(400).json({ message: 'Import up to 200 products at a time.' });
    const has = key => keys.includes(key);
    if (!has('productId') && !has('sku') && !(has('name') && has('category') && has('price') && has('image'))) {
      return res.status(400).json({ message: 'Include SKU or Database product ID for updates. New products need name, category, price and image.' });
    }
    const categories = enrichCategories(await Category.find(categoryScope(req)).lean());
    const categoryByName = new Map();
    categories.forEach(category => { categoryByName.set(category.fullName.toLowerCase(), category); categoryByName.set(category.name.toLowerCase(), category); });
    let last = await Product.findOne(scope(req)).sort({ legacyId: -1 }).select('legacyId').lean();
    let nextLegacyId = last ? last.legacyId + 1 : 1;
    const seenIdentifiers = new Set();
    const summary = { created: 0, updated: 0, failed: 0, results: [], errors: [] };

    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const values = rows[rowIndex];
      const row = Object.fromEntries(keys.map((key, index) => [key, values[index] ?? '']));
      const rowNumber = rowIndex + 2;
      try {
        const sku = String(row.sku || '').trim().toUpperCase();
        const id = String(row.productId || '').trim();
        if (sku && !/^[A-Z0-9][A-Z0-9-]{2,39}$/.test(sku)) throw new Error('SKU must be 3–40 characters and contain only letters, numbers and hyphens.');
        if (id && !mongoose.isObjectIdOrHexString(id)) throw new Error('Database product ID is not valid.');
        const identity = id ? `id:${id}` : sku ? `sku:${sku}` : '';
        if (identity && seenIdentifiers.has(identity)) throw new Error('This product ID or SKU appears more than once in the same file. Keep one row per product.');
        if (identity) seenIdentifiers.add(identity);

        let existing = null;
        if (id) existing = await Product.findOne({ _id: id, ...scope(req) });
        if (sku) {
          const bySku = await Product.findOne({ sku, ...scope(req) });
          if (existing && bySku && String(existing._id) !== String(bySku._id)) throw new Error('The database product ID and SKU refer to different products.');
          existing = existing || bySku;
        }
        if ((id || sku) && !existing) throw new Error(`No existing product matches ${id ? 'database ID ' + id : 'SKU ' + sku}. New products should leave both identifiers blank.`);

        const seoOnly = existing && !['price','salePrice','image','images','videos','description','keyFeatures','colors','variants','stockQuantity','brand','productType','attributesJson','available','isNew','labels','customLabels','tag'].some(key => has(key) && String(row[key] ?? '') !== '');
        if (seoOnly) {
          const updates = {};
          const seoMap = { slug: ['slug','seoSlug'], seoTitle: ['seoTitle'], metaDescription: ['metaDescription'], focusKeyword: ['focusKeyword'], seoDescription: ['seoDescription'], imageAltText: ['imageAltText'] };
          for (const [field] of Object.entries(seoMap)) if (has(field) && row[field] !== '') {
            const max = { slug: 120, seoTitle: 70, metaDescription: 170, focusKeyword: 100, seoDescription: 500, imageAltText: 180 }[field];
            if (String(row[field]).length > max) throw new Error(`${field} exceeds ${max} characters.`);
            updates[field] = field === 'slug' ? slugify(String(row[field])) : String(row[field]).trim();
          }
          if (has('secondaryKeywords') && row.secondaryKeywords !== '') {
            const list = importList(row.secondaryKeywords);
            if (list.length > 12 || list.some(item => typeof item !== 'string' || item.length > 100)) throw new Error('Secondary keywords must contain up to 12 phrases, each no longer than 100 characters.');
            updates.secondaryKeywords = [...new Set(list.map(item => item.trim()).filter(Boolean))];
          }
          if (!Object.keys(updates).length) throw new Error('This row contains no SEO fields to update.');
          if (updates.slug) {
            const conflict = await Product.exists({ ...scope(req), slug: updates.slug, _id: { $ne: existing._id } });
            if (conflict) throw new Error(`The URL slug "${updates.slug}" is already assigned to another product.`);
          }
          existing.set(updates); await existing.save();
          await audit(req, 'product.updated', 'Product', existing._id, { name: existing.name, source: 'seo_spreadsheet_import' });
          summary.updated++; summary.results.push({ row: rowNumber, action: 'updated', sku: existing.sku, name: existing.name, fields: Object.keys(updates) });
          continue;
        }

        const categoryName = String(row.category || existing?.categoryId?.name || '').trim().toLowerCase();
        const category = categoryName ? categoryByName.get(categoryName) : (existing ? categories.find(item => String(item._id) === String(existing.categoryId)) : null);
        if (!category || !category.active) throw new Error('Category is missing, unknown, or hidden.');
        const parseArrayField = (key, fallback) => has(key) && row[key] !== '' ? importList(row[key]) : fallback;
        const incomingImages = has('images') && row.images !== '' ? importJson(row.images, []) : undefined;
        const variantsRaw = has('variants') && row.variants !== '' ? (String(row.variants).trim().startsWith('[') ? importJson(row.variants, []) : importList(row.variants).map(name => ({ name }))) : undefined;
        const normalVariants = Array.isArray(variantsRaw) ? variantsRaw.map(item => {
          const name = typeof item === 'string' ? item : item.name;
          const oldVariant = existing?.variants?.find(variant => variant.name === name);
          const id = typeof item === 'object' && item._id ? item._id : oldVariant?._id;
          return { name, price: typeof item === 'object' ? (item.price ?? item.regularPrice ?? null) : null, salePrice: typeof item === 'object' ? (item.salePrice ?? null) : null, ...(id ? { _id: id } : {}) };
        }) : undefined;
        const attrs = has('attributesJson') && row.attributesJson !== '' ? importJson(row.attributesJson, {}) : undefined;
        const body = existing ? existing.toObject() : {};
        for (const key of ['name','price','salePrice','image','description','brand','productType','stockQuantity','slug','seoTitle','metaDescription','focusKeyword','seoDescription','imageAltText','tag']) if (has(key) && row[key] !== '') body[key] = row[key];
        if (has('image') && row.image !== '') body.image = row.image;
        if (incomingImages !== undefined) body.images = row.image ? [row.image, ...incomingImages.filter(image => image !== row.image)] : incomingImages; else if (!existing && body.image) body.images = [body.image];
        if (normalVariants !== undefined && existing?.defaultVariantId && !normalVariants.some(variant => String(variant._id || '') === String(existing.defaultVariantId))) { body.defaultVariantId = null; body.defaultVariantName = ''; }
        if (has('videos') && row.videos !== '') body.videos = parseArrayField('videos', []);
        if (has('keyFeatures') && row.keyFeatures !== '') body.keyFeatures = parseArrayField('keyFeatures', []);
        if (has('colors') && row.colors !== '') body.colors = parseArrayField('colors', []);
        if (normalVariants !== undefined) body.variants = normalVariants;
        if (has('secondaryKeywords') && row.secondaryKeywords !== '') body.secondaryKeywords = parseArrayField('secondaryKeywords', []);
        if (has('labels') && row.labels !== '') body.labels = parseArrayField('labels', []);
        if (has('customLabels') && row.customLabels !== '') body.customLabels = parseArrayField('customLabels', []);
        if (attrs !== undefined) body.attributes = attrs;
        if (has('audience') && row.audience !== '') body.gender = row.audience;
        if (has('available') && row.available !== '') body.available = importBoolean(row.available, true);
        if (has('isNew') && row.isNew !== '') body.isNew = importBoolean(row.isNew, false);
        if (!existing && (!row.name || !row.category || row.price === '' || !(row.image || (incomingImages || []).length))) throw new Error('New products require name, category, price and a main image.');
        if (existing && has('archived') && row.archived !== '') existing.archived = importBoolean(row.archived, existing.archived);
        const product = productData(body);
        if (!product) throw new Error('Product values are invalid. Check prices, images, options and SEO field lengths.');
        product.attributes = productAttributes(product.attributes, category.attributes);
        if (product.attributes === null) throw new Error('Category attributes are incomplete or invalid.');
        const nextSlug = product.slug || (existing?.slug || slugify(product.name));
        const slugConflict = await Product.exists({ ...scope(req), slug: nextSlug, ...(existing ? { _id: { $ne: existing._id } } : {}) });
        if (slugConflict) throw new Error(`The URL slug "${nextSlug}" is already used. Provide a unique slug.`);
        if (existing) {
          const incomingSku = sku || existing.sku;
          if (incomingSku) {
            const skuConflict = await Product.exists({ ...scope(req), sku: incomingSku, _id: { $ne: existing._id } });
            if (skuConflict) throw new Error(`SKU ${incomingSku} is already assigned to another product.`);
          }
          const { defaultVariantName, ...fields } = product;
          existing.set({ ...fields, sku: incomingSku, categoryId: category._id, slug: nextSlug });
          if (defaultVariantName) existing.defaultVariantId = existing.variants.find(variant => variant.name === defaultVariantName)?._id || null;
          await existing.save();
          await audit(req, 'product.updated', 'Product', existing._id, { name: existing.name, source: 'spreadsheet_import' });
          summary.updated++; summary.results.push({ row: rowNumber, action: 'updated', sku: existing.sku, name: existing.name });
        } else {
          const finalSku = sku || await generateProductSku(req.shop?._id || null, category.name);
          if (await Product.exists({ ...scope(req), sku: finalSku })) throw new Error(`SKU ${finalSku} is already assigned to another product. Use that SKU to update the existing product.`);
          const { defaultVariantName, ...fields } = product;
          const created = await Product.create({ ...scope(req), ...fields, sku: finalSku, categoryId: category._id, slug: nextSlug, legacyId: nextLegacyId++ });
          if (defaultVariantName) { created.defaultVariantId = created.variants.find(variant => variant.name === defaultVariantName)?._id || null; await created.save(); }
          await audit(req, 'product.created', 'Product', created._id, { name: created.name, source: 'spreadsheet_import' });
          summary.created++; summary.results.push({ row: rowNumber, action: 'created', sku: created.sku, name: created.name });
        }
      } catch (error) {
        summary.failed++; const detail = { row: rowNumber, message: error.message || 'Invalid row.' };
        summary.errors.push(detail); summary.results.push({ ...detail, action: 'failed' });
      }
    }
    res.status(200).json({ ...summary, imported: summary.created + summary.updated, message: `Import finished: ${summary.created} created, ${summary.updated} updated, ${summary.failed} failed.` });
  } catch (error) { next(error); }
});

router.delete('/products/:id', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, ...scope(req) });
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    const Order = require('../models/Order');
    const hasOrderHistory = await Order.exists({ 'items.productId': product.legacyId, ...scope(req) });
    if (hasOrderHistory) return res.status(409).json({ message: 'This product has order history. Archive it instead to preserve past order records.' });
    await product.deleteOne();
    await audit(req, 'product.deleted', 'Product', product._id, { name: product.name });
    res.status(204).end();
  } catch (error) { next(error); }
});

router.get('/categories', requirePermission('products:read'), async (req, res, next) => {
  try {
    const categoryTenant = { shopId: req.shopId || null };
    // Do not prune empty/custom categories during a read. A newly-created category
    // must remain available while the administrator is still preparing its products.
    const watchDefinition = [
      { key: 'brand', label: 'Brand', type: 'text', options: [], required: false, unit: '' },
      { key: 'watch_type', label: 'Watch type', type: 'select', options: ['Analog', 'Digital', 'Quartz', 'Automatic', 'Smartwatch', 'Sport', 'Dress', 'Chronograph', 'Other'], required: false, unit: '' },
      { key: 'audience', label: 'Audience', type: 'select', options: ['Men', 'Women', 'Unisex'], required: false, unit: '' },
      { key: 'case_diameter', label: 'Case diameter', type: 'select', options: ['24', '26', '28', '30', '32', '34', '36', '38', '40', '42', '44', '46', '48', '50'], required: false, unit: 'mm' },
      { key: 'band_width', label: 'Band width', type: 'select', options: ['10', '12', '14', '16', '18', '20', '22', '24', '26'], required: false, unit: 'mm' }
    ];
    const perfumeDefinition = [
      { key: 'brand', label: 'Brand', type: 'text', options: [], required: false, unit: '' },
      { key: 'fragrance_type', label: 'Fragrance type', type: 'text', options: [], required: false, unit: '' },
      { key: 'concentration', label: 'Fragrance concentration', type: 'select', options: ['Extrait', '20–30%', '15–20%', '5–15%', '1–5%', 'Other'], required: false, unit: '' },
      { key: 'audience', label: 'Audience', type: 'select', options: ['Men', 'Women', 'Unisex'], required: true, unit: '' },
      { key: 'fragrance_volume', label: 'Fragrance volume', type: 'text', options: [], required: true, unit: 'ml' },
      { key: 'scent_family', label: 'Scent family', type: 'text', options: [], required: false, unit: '' }
    ];
    const sneakerDefinition = [
      { key: 'brand', label: 'Brand', type: 'text', options: [], required: false, unit: '' },
      { key: 'sneaker_type', label: 'Sneaker type', type: 'select', options: ['Lifestyle', 'Running', 'Training', 'Basketball', 'Skate', 'Walking', 'High-top', 'Low-top', 'Other'], required: false, unit: '' },
      { key: 'colour', label: 'Colour', type: 'text', options: [], required: false, unit: '' },
      { key: 'material', label: 'Material', type: 'text', options: [], required: false, unit: '' },
      { key: 'audience', label: 'Audience', type: 'select', options: ['Men', 'Women', 'Unisex', 'Kids'], required: false, unit: '' }
    ];
    for (const [slug, name, attributes] of [['watches', 'Watches', watchDefinition], ['perfumes', 'Perfumes', perfumeDefinition], ['sneakers', 'Sneakers', sneakerDefinition]]) {
      await Category.updateOne({ ...categoryTenant, slug }, { $setOnInsert: { ...categoryTenant, parentId: null, name, slug, active: true, attributes, sortOrder: ['watches','perfumes','sneakers'].indexOf(slug) } }, { upsert: true });
    }
    // Older installs may already have a Sneakers category created without the
    // starter fields. Add defaults only when its attribute list is empty; preserve
    // any attributes the administrator has customised.
    await Category.updateOne({ ...categoryTenant, slug: 'sneakers', $or: [{ attributes: { $exists: false } }, { attributes: { $size: 0 } }] }, { $set: { attributes: sneakerDefinition } });
    // Sneaker size is a purchase variation, not a category attribute. Clean up
    // the legacy required attribute on existing category documents so product
    // validation cannot reject a product whose sizes are correctly configured
    // in its variants.
    await Category.updateMany({ ...categoryTenant, slug: 'sneakers' }, { $pull: { attributes: { key: 'size' } } });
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
    if (slug.length > 100) return res.status(400).json({ message: 'This category name or parent path is too long. Shorten the category name.' });
    if (await Category.exists({ ...categoryScope(req), slug })) return res.status(409).json({ message: 'A category with that name already exists in this shop.' });
    let category;
    try {
      category = await Category.create({ ...scope(req), parentId: parent?._id || null, name, slug, sortOrder: Number(req.body.sortOrder) || 0 });
    } catch (error) {
      if (error?.code === 11000) return res.status(409).json({ message: 'A category with that name already exists in this shop.' });
      throw error;
    }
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
    if (req.body.attributes !== undefined) {
      const attributes = categoryAttributes(req.body.attributes);
      if (attributes === null) return res.status(400).json({ message: 'Check the attribute names, types, and options. Select attributes need at least one option.' });
      category.attributes = attributes;
    }
    if (req.body.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) category.sortOrder = Number(req.body.sortOrder);
    await category.save();
    await audit(req, 'category.updated', 'Category', category._id, { name: category.name });
    res.json({ category });
  } catch (error) { next(error); }
});

function csvCell(value) {
  let textValue;
  if (value == null) textValue = '';
  else if (Array.isArray(value) || typeof value === 'object') textValue = JSON.stringify(value);
  else textValue = String(value);
  // Prevent spreadsheet formula injection while preserving ordinary text.
  if (/^[\s]*[=+@\-]/.test(textValue)) textValue = `'${textValue}`;
  return `"${textValue.replace(/"/g, '""')}"`;
}

router.get('/products/export.csv', requirePermission('products:read'), async (req, res, next) => {
  try {
    const filter = scope(req);
    if (req.query.status === 'archived') filter.archived = true;
    else if (req.query.status !== 'all') filter.archived = { $ne: true };
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (q) {
      const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: new RegExp(safe, 'i') },
        { description: new RegExp(safe, 'i') },
        { sku: new RegExp(safe, 'i') }
      ];
    }
    if (req.query.categoryId) filter.categoryId = req.query.categoryId;
    if (req.query.available !== undefined) filter.available = req.query.available === 'true';
    if (req.query.stock === 'out') filter.stockQuantity = 0;
    if (req.query.stock === 'low') filter.stockQuantity = { $gt: 0, $lte: 5 };
    if (req.query.stock === 'tracked') filter.stockQuantity = { $ne: null };

    const products = await Product.find(filter)
      .populate('categoryId', 'name parentId')
      .populate('brandId', 'name')
      .sort({ legacyId: 1, _id: 1 })
      .lean();
    const categoryRows = enrichCategories(await Category.find(categoryScope(req)).lean());
    const categoryPathById = new Map(categoryRows.map(category => [String(category._id), category.fullName]));
    const headers = [
      'Database product ID', 'SKU', 'Legacy product number', 'Product name', 'Category', 'Brand', 'Audience',
      'Product type', 'Regular price', 'Sale price', 'Selling price', 'Stock quantity',
      'Available', 'Archived', 'New arrival', 'Tag', 'Labels', 'Custom labels',
      'Description', 'Key features', 'Colours', 'Variants', 'Images', 'Videos',
      'Main image', 'Product attributes', 'URL slug', 'SEO title', 'Meta description',
      'Focus keyword', 'Secondary keywords', 'SEO description', 'Image alt text', 'Created at', 'Updated at'
    ];
    const rows = products.map(product => {
      const regularPrice = Number(product.price || 0);
      const salePrice = product.salePrice != null && Number(product.salePrice) <= regularPrice ? Number(product.salePrice) : regularPrice;
      const categoryId = product.categoryId?._id || product.categoryId;
      const category = categoryPathById.get(String(categoryId)) || product.categoryId?.name || product.category || '';
      const variants = (product.variants || product.models || []).map(variant => typeof variant === 'string' ? { name: variant } : {
        _id: variant._id ? String(variant._id) : undefined, name: variant.name,
        regularPrice: variant.price ?? regularPrice,
        salePrice: variant.salePrice ?? variant.price ?? salePrice
      });
      const attributes = product.attributes instanceof Map ? Object.fromEntries(product.attributes) : (product.attributes || {});
      return [
        String(product._id), product.sku, product.legacyId, product.name, category, product.brandId?.name || product.brand,
        attributes.audience || product.gender, product.productType || product.watchType,
        regularPrice, product.salePrice, salePrice, product.stockQuantity,
        product.available !== false, !!product.archived, !!product.isNew, product.tag,
        product.labels || [], product.customLabels || [], product.description,
        product.keyFeatures || [], product.colors || [], variants,
        product.images || (product.image ? [product.image] : []), product.videos || [], product.image,
        attributes, product.slug, product.seoTitle || '', product.metaDescription || '', product.focusKeyword || '',
        product.secondaryKeywords || [], product.seoDescription || '', product.imageAltText || '', product.createdAt, product.updatedAt
      ];
    });
    const csv = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
    const date = new Date().toISOString().slice(0, 10);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="mm-luxe-products-${date}.csv"`);
    res.send(`\uFEFF${csv}\r\n`);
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
    // Keep every sort option offered by the admin catalogue UI in sync with
    // the database query. Add a deterministic tie-breaker so pagination does
    // not shuffle products that share the same name, price, or timestamp.
    const sortOptions = {
      name: { name: 1, _id: 1 },
      price: { price: 1, _id: 1 },
      '-price': { price: -1, _id: 1 },
      newest: { createdAt: -1, _id: -1 },
      updated: { updatedAt: -1, _id: -1 }
    };
    const sort = sortOptions[String(req.query.sort || '')] || { legacyId: 1, _id: 1 };
    const [products, total] = await Promise.all([Product.find(filter).populate('categoryId', 'name').populate('brandId', 'name slug active').sort(sort).skip((page - 1) * limit).limit(limit).lean(), Product.countDocuments(filter)]);
    const categoryRows = enrichCategories(await Category.find(categoryScope(req)).lean());
    const pathById = new Map(categoryRows.map(category => [String(category._id), category.fullName]));
    res.json({ products: products.map(product => ({ ...publicProduct(product), _id: product._id, categoryId: product.categoryId?._id, categoryPath: pathById.get(String(product.categoryId?._id)) || product.categoryId?.name || '', categoryActive: product.categoryId?.active !== false, archived: !!product.archived })), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

router.get('/products/:id', requirePermission('products:read'), async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, ...scope(req) }).populate('categoryId', 'name active attributes slug').populate('brandId', 'name slug active').lean();
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    const categoryRows = enrichCategories(await Category.find(categoryScope(req)).lean());
    const selectedCategory = categoryRows.find(category => String(category._id) === String(product.categoryId?._id));
    res.json({ product: {
      ...publicProduct(product), price: product.price, salePrice: product.salePrice,
      variants: (product.variants?.length ? product.variants : (product.models || []).map(name => ({ name, price: null, salePrice: null }))).map(variant => ({ _id: variant._id ? String(variant._id) : null, name: variant.name, price: variant.price ?? null, salePrice: variant.salePrice ?? null })),
      variationsEnabled: !!product.variationsEnabled,
      defaultVariantId: product.defaultVariantId ? String(product.defaultVariantId) : null,
      _id: product._id, categoryId: product.categoryId?._id,
      categoryPath: selectedCategory?.fullName || product.categoryId?.name || '',
      attributeDefinitions: selectedCategory?.attributes || [],
      categoryActive: product.categoryId?.active !== false, archived: !!product.archived,
      stockQuantity: product.stockQuantity, updatedAt: product.updatedAt
    } });
  } catch (error) { next(error); }
});

router.post('/products', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const data = productData(req.body || {});
    const category = await Category.findOne({ _id: req.body && req.body.categoryId, ...categoryScope(req) }).lean();
    const brand = req.body?.brandId ? await Brand.findOne({ _id: req.body.brandId, ...scope(req), active: true }).lean()
      : (req.body?.brand ? await Brand.findOne({ ...scope(req), active: true, name: String(req.body.brand).trim() }).lean() : null);
    if (!data) return res.status(400).json({ message: 'Check the product name, price, image links, sale price, and option prices.' });
    if (!category) return res.status(400).json({ message: 'The selected category is no longer available. Refresh the category list and choose again.' });
    if (!category.active) return res.status(400).json({ message: 'The selected category is hidden. Make it visible before adding products.' });
    if (req.body?.brandId && !brand) return res.status(400).json({ message: 'Choose an active brand.' });
    if (req.body?.brand && !brand) return res.status(400).json({ message: 'Choose an active brand from the brand collection.' });
    if (brand) { data.brandId = brand._id; data.brand = brand.name; }
    data.attributes = productAttributes(data.attributes, category.attributes);
    if (data.attributes === null) return res.status(400).json({ message: 'Complete the required category attributes and choose valid options.' });
    const lastProduct = await Product.findOne(scope(req)).sort({ legacyId: -1 }).lean();
    const { defaultVariantName, ...productFields } = data;
    const sku = await generateProductSku(req.shop?._id || null, category.name);
    const product = await Product.create({ ...scope(req), ...productFields, sku, categoryId: category._id, slug: data.slug || slugify(data.name), legacyId: lastProduct ? lastProduct.legacyId + 1 : 1 });
    if (defaultVariantName) { product.defaultVariantId = product.variants.find(variant => variant.name === defaultVariantName)?._id || null; await product.save(); }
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
    const brandId = req.body?.brandId === undefined ? product.brandId : req.body.brandId;
    const currentBrandId = product.brandId ? String(product.brandId._id || product.brandId) : '';
    let brand = null;
    if (brandId) {
      const candidate = await Brand.findOne({ _id: brandId, ...scope(req) }).lean();
      brand = candidate && (candidate.active || String(candidate._id) === currentBrandId) ? candidate : null;
      if (!brand) return res.status(400).json({ message: 'Choose an active brand.' });
    } else if (req.body?.brandId === undefined && req.body?.brand) {
      brand = await Brand.findOne({ ...scope(req), active: true, name: String(req.body.brand).trim() }).lean();
    }
    if (!data) return res.status(400).json({ message: 'Check the product name, price, image links, sale price, and option prices.' });
    if (!category) return res.status(400).json({ message: 'The selected category is no longer available. Refresh the category list and choose again.' });
    if (!category.active) return res.status(400).json({ message: 'The selected category is hidden. Make it visible before saving products.' });
    if (brandId && !brand) return res.status(400).json({ message: 'Choose an active brand.' });
    if (brand) { data.brandId = brand._id; data.brand = brand.name; } else if (req.body?.brandId === null) { data.brandId = null; }
    data.attributes = productAttributes(data.attributes, category.attributes);
    if (data.attributes === null) return res.status(400).json({ message: 'Complete the required category attributes and choose valid options.' });
    const { defaultVariantName, ...productFields } = data;
    if (defaultVariantName && !productFields.defaultVariantId) productFields.defaultVariantId = product.variants.find(variant => variant.name === defaultVariantName)?._id || null;
    const nextSlug = req.body?.slug !== undefined ? (data.slug || slugify(data.name)) : (product.slug || slugify(data.name));
    product.set({ ...productFields, categoryId: category._id, slug: nextSlug });
    await product.save();
    await audit(req, 'product.updated', 'Product', product._id, { name: product.name });
    const populated = await product.populate('categoryId', 'name');
    res.json({ product: { ...publicProduct(populated), _id: product._id, categoryActive: populated.categoryId?.active !== false, archived: !!product.archived, updatedAt: product.updatedAt } });
  } catch (error) { next(error); }
});

router.patch('/products/seo/bulk', requirePermission('products:manage'), async (req, res, next) => {
  try {
    const updates = Array.isArray(req.body) ? req.body : (Array.isArray(req.body?.updates) ? req.body.updates : []);
    if (!updates.length || updates.length > 200) return res.status(400).json({ message: 'Submit between 1 and 200 product SEO updates.' });
    const allowed = ['slug', 'seoTitle', 'metaDescription', 'focusKeyword', 'secondaryKeywords', 'seoDescription', 'imageAltText'];
    const errors = [], prepared = [], seen = new Set();
    for (let index = 0; index < updates.length; index++) {
      const row = updates[index] || {};
      const id = row.id || row.productId || row._id;
      const sku = typeof row.sku === 'string' ? row.sku.trim().toUpperCase() : '';
      if ((!id || !mongoose.isObjectIdOrHexString(String(id))) && !sku) { errors.push({ row: index + 1, message: 'Provide a valid product database ID or SKU.' }); continue; }
      let product = id && mongoose.isObjectIdOrHexString(String(id)) ? await Product.findOne({ _id: id, ...scope(req) }).select('_id sku').lean() : null;
      if (sku) {
        const bySku = await Product.findOne({ sku, ...scope(req) }).select('_id sku').lean();
        if (product && bySku && String(product._id) !== String(bySku._id)) { errors.push({ row: index + 1, message: 'The database ID and SKU refer to different products.' }); continue; }
        product = product || bySku;
      }
      if (!product) { errors.push({ row: index + 1, message: `Product not found${sku ? ` for SKU ${sku}` : ''}.` }); continue; }
      const productId = String(product._id);
      if (seen.has(productId)) { errors.push({ row: index + 1, message: 'This product appears more than once in the SEO update file.' }); continue; }
      seen.add(productId);
      const fields = {};
      for (const key of allowed) {
        if (row[key] === undefined) continue;
        if (key === 'secondaryKeywords') {
          if (!Array.isArray(row[key]) || row[key].length > 12 || row[key].some(value => typeof value !== 'string' || value.length > 100)) {
            errors.push({ row: index + 1, message: 'Secondary keywords must be an array of up to 12 phrases, each no longer than 100 characters.' });
            continue;
          }
          fields[key] = [...new Set(row[key].map(value => value.trim()).filter(Boolean))];
        } else {
          const limits = { slug: 120, seoTitle: 70, metaDescription: 170, focusKeyword: 100, seoDescription: 500, imageAltText: 180 };
          if (typeof row[key] !== 'string' || row[key].length > limits[key]) { errors.push({ row: index + 1, message: `${key} must be text no longer than ${limits[key]} characters.` }); continue; }
          fields[key] = key === 'slug' ? slugify(row[key]) : row[key].trim();
          if (key === 'slug' && !fields[key]) errors.push({ row: index + 1, message: 'URL slug cannot be blank.' });
        }
      }
      if (!Object.keys(fields).length) errors.push({ row: index + 1, message: 'No SEO fields were supplied.' });
      else prepared.push({ id: productId, fields, row: index + 1 });
    }
    if (errors.length) return res.status(400).json({ message: 'No SEO updates were applied. Correct the listed rows and retry.', errors });
    const ids = prepared.map(item => item.id);
    const existing = await Product.find({ _id: { $in: ids }, ...scope(req) }).select('_id').lean();
    const found = new Set(existing.map(item => String(item._id)));
    const missing = prepared.filter(item => !found.has(item.id));
    if (missing.length) return res.status(404).json({ message: 'Some products were not found in this administrator scope. No updates were applied.', errors: missing.map(item => ({ row: item.row, message: 'Product not found.' })) });
    const slugOwners = new Map();
    for (const item of prepared) if (item.fields.slug) {
      const key = item.fields.slug.toLowerCase();
      if (slugOwners.has(key)) return res.status(409).json({ message: `Duplicate slug in import: ${key}. No updates were applied.` });
      slugOwners.set(key, item.id);
      const conflict = await Product.exists({ ...scope(req), slug: key, _id: { $ne: item.id } });
      if (conflict) return res.status(409).json({ message: `The slug "${key}" is already used by another product. No updates were applied.` });
    }
    const operations = prepared.map(item => ({ updateOne: { filter: { _id: item.id, ...scope(req) }, update: { $set: item.fields } } }));
    const result = await Product.bulkWrite(operations, { ordered: true });
    await audit(req, 'product.seo.bulk_updated', 'Product', null, { count: result.modifiedCount, productIds: ids });
    res.json({ updated: result.modifiedCount, matched: result.matchedCount });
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
