const crypto = require('node:crypto');

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function categoryCode(categoryName = '') {
  const normalised = String(categoryName).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (/^(watches|watch|timepieces?)$/.test(normalised)) return 'WT';
  if (/^(perfumes?|fragrances?|scents?)$/.test(normalised)) return 'SC';
  const words = normalised.split(/\s+/).filter(Boolean);
  const code = words.length > 1
    ? words.slice(0, 2).map(word => word[0]).join('')
    : (words[0] || 'PR').slice(0, 2);
  return code.toUpperCase().padEnd(2, 'X').slice(0, 2);
}

function randomToken(length = 6) {
  const bytes = crypto.randomBytes(length);
  return Array.from(bytes, byte => ALPHABET[byte % ALPHABET.length]).join('');
}

async function generateProductSku(shopId, categoryName) {
  const Product = require('../models/Product');
  const tenant = shopId ? { shopId } : { shopId: null };
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const sku = `MMLH-${categoryCode(categoryName)}-${randomToken()}`;
    if (!(await Product.exists({ ...tenant, sku }))) return sku;
  }
  throw new Error('Could not allocate a unique product code. Please try again.');
}

module.exports = { categoryCode, generateProductSku };
