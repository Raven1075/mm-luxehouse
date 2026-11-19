const dns = require('node:dns');

dns.setServers(['8.8.8.8', '1.1.1.1']);

const mongoose = require('mongoose');
const path = require('path');

require('dotenv').config({
  path: path.join(__dirname, '../.env')
});

const Shop = require('../models/Shop');
const AdminUser = require('../models/AdminUser');
const { normaliseEmail, hashPassword } = require('../services/adminAuth');
async function main() {
  const name = (process.env.BOOTSTRAP_ADMIN_NAME || '').trim();
  const email = normaliseEmail(process.env.BOOTSTRAP_ADMIN_EMAIL);
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const shopName = (process.env.BOOTSTRAP_SHOP_NAME || 'M&M Luxe House').trim();
  const shopSlug = (process.env.BOOTSTRAP_SHOP_SLUG || 'mm-luxe-house').trim().toLowerCase();
  if (!process.env.MONGODB_URI || !name || !email || !password || !shopName || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(shopSlug)) {
    throw new Error('Set MONGODB_URI, BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD, and a valid optional BOOTSTRAP_SHOP_SLUG.');
  }
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  if (await AdminUser.exists({ email })) throw new Error('An administrator with this email already exists. Bootstrap does not reset accounts.');
  const shop = await Shop.findOneAndUpdate({ slug: shopSlug }, { $setOnInsert: { slug: shopSlug, name: shopName, active: true } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  await AdminUser.create({ name, email, passwordHash: await hashPassword(password), role: 'super_admin', shopId: null });
  console.log(`Bootstrap administrator created for ${shop.name}. Remove BOOTSTRAP_ADMIN_PASSWORD from the environment now.`);
}

main().catch(error => { console.error(`Bootstrap failed: ${error.message}`); process.exitCode = 1; }).finally(() => mongoose.disconnect());
