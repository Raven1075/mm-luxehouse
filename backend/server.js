const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { seedDeliveryLocations } = require('./services/seed');
const { connectCache, closeCache } = require('./services/cache');
const optimizedAssets = require('./middleware/optimizedAssets');

const app = express();
const frontendDir = path.join(__dirname, '../frontend');
const logoPath = path.join(frontendDir, 'assets/images/favicon.png');
const indexPath = path.join(frontendDir, 'index.html');
const allowedOrigins = (process.env.ADMIN_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

app.disable('x-powered-by');
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const isAllowed = !origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin) || allowedOrigins.includes('*');
  if (isAllowed && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Shop-Id');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
// Preserve the exact raw bytes for Paystack webhook signature verification.
app.use('/api/payments/paystack/webhook', express.raw({ type: 'application/json', limit: '100kb' }));
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: true }));

const requireDatabase = (req, res, next) => mongoose.connection.readyState === 1 ? next() : res.status(503).json({ error: 'database_unavailable', message: 'The database is temporarily unavailable. Wait for the backend to reconnect, then retry.' });

app.get('/favicon.ico', (req, res) => res.sendFile(logoPath));
app.get('/api/health', (req, res) => res.json({ status: 'ok', app: 'M&M Luxe House', database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable', cache: process.env.REDIS_URL ? 'redis-configured' : 'disabled' }));
app.use('/api/delivery', requireDatabase, require('./routes/delivery'));
const ordersRouter = require('./routes/orders');
app.use('/api/orders', requireDatabase, ordersRouter);

// Paystack notifies the backend directly when a payment succeeds. Never trust
// an unsigned webhook or mark an order paid from a browser redirect alone.
app.post('/api/payments/paystack/webhook', requireDatabase, async (req, res) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const signature = req.get('Paystack-Signature') || req.get('X-Paystack-Signature') || '';
    const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET || process.env.PAYSTACK_SECRET_KEY || '';
    if (!signingSecret || !signature) return res.status(401).send('Invalid signature');
    const expected = require('node:crypto').createHmac('sha512', signingSecret).update(rawBody).digest('hex');
    const supplied = Buffer.from(signature, 'hex');
    const calculated = Buffer.from(expected, 'hex');
    if (supplied.length !== calculated.length || !require('node:crypto').timingSafeEqual(supplied, calculated)) {
      return res.status(401).send('Invalid signature');
    }
    const event = JSON.parse(rawBody.toString('utf8'));
    if (event.event === 'charge.success' && event.data && event.data.reference) {
      const result = await ordersRouter.markPaystackPaid(event.data.reference, event.data);
      if (!result) return res.status(503).send('Order not found yet');
    }
    return res.sendStatus(200);
  } catch (error) {
    console.error('Paystack webhook could not be processed:', error.message);
    return res.sendStatus(500);
  }
});
app.use('/api/catalogue', requireDatabase, require('./routes/catalogue'));

// WhatsApp/social preview endpoint. Social crawlers do not execute the storefront
// JavaScript, so return product Open Graph tags directly from the database.
app.get('/share/product/:id', requireDatabase, async (req, res, next) => {
  try {
    const Product = require('./models/Product');
    const legacyId = Number(req.params.id);
    if (!Number.isSafeInteger(legacyId) || legacyId < 1) return res.status(404).send('Product not found.');
    const product = await Product.findOne({ shopId: null, legacyId, archived: { $ne: true } }).lean();
    if (!product) return res.status(404).send('Product not found.');
    const origin = `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
    const productUrl = `${origin}/product.html?id=${encodeURIComponent(legacyId)}`;
    const rawImage = (Array.isArray(product.images) && product.images[0]) || product.image || '';
    const imageUrl = rawImage ? (/^https?:\/\//i.test(rawImage) ? rawImage : new URL(rawImage.replace(/^\//, ''), `${origin}/`).href) : `${origin}/assets/images/mm-luxe-house-logo.png`;
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
    const title = `${product.name} | M&M Luxe House`;
    const description = String(product.description || `Discover ${product.name} at M&M Luxe House.`).replace(/\s+/g, ' ').slice(0, 240);
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(productUrl)}"><meta property="og:type" content="product"><meta property="og:site_name" content="M&M Luxe House"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(productUrl)}"><meta property="og:image" content="${escapeHtml(imageUrl)}"><meta property="og:image:alt" content="${escapeHtml(product.name)}"><meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=${escapeHtml(productUrl)}"></head><body><p>Opening <a href="${escapeHtml(productUrl)}">${escapeHtml(product.name)}</a> at M&amp;M Luxe House…</p><script>location.replace(${JSON.stringify(productUrl)});</script></body></html>`);
  } catch (error) { next(error); }
});

app.use('/api/admin/auth', requireDatabase, require('./routes/auth'));
app.use('/api/admin/users', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminUsers'));
app.use('/api/admin/catalogue', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminCatalogue'));
app.use('/api/admin/images', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminImages'));
app.use('/api/admin/brands', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminBrands').router);
app.use('/api/admin/orders', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminOrders'));
app.use('/api/admin/inventory', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminInventory'));
app.use('/api/admin/customers', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminCustomers'));
app.use('/api/admin', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ message: 'Not found.' }));

// Serve WebP and Brotli sidecars when the browser supports them.
app.use(optimizedAssets(frontendDir));
app.use(express.static(frontendDir, {
  etag: true,
  lastModified: true,
  maxAge: '1d',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    else if (filePath.includes(`${path.sep}uploads${path.sep}products${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    else if (/\.(?:js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    else res.setHeader('Cache-Control', 'public, max-age=86400');
  }
}));
app.get('/{*splat}', (req, res) => res.sendFile(indexPath));

app.use((error, req, res, next) => {
  if (error && error.code === 11000) return res.status(409).json({ message: 'That record already exists.' });
  if (error && error.name === 'ValidationError') return res.status(400).json({ message: error.message });
  console.error(error);
  res.status(error.status || 500).json({ message: error.status ? error.message : 'Something went wrong. Please try again.' });
});

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI;

app.listen(PORT, () => console.log(`M&M Luxe House running at http://localhost:${PORT}`));
mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
  .then(async () => {
    const added = await seedDeliveryLocations();
    await connectCache();
    console.log(`Database connected. Delivery locations ready${added ? ` (${added} added)` : ''}.`);

    // Keep MongoDB's image library refreshed from Cloudinary. Cloudinary stores
    // the files; MongoDB stores the URLs and metadata read by the admin gallery.
    const { getCloudinaryConfig, syncCloudinaryAssets } = require('./services/cloudinaryLibrary');
    const syncLibrary = async label => {
      try {
        getCloudinaryConfig();
        const result = await syncCloudinaryAssets({ shopId: null, maxAssets: 100000 });
        console.log(`Cloudinary ${label}: ${result.imported} imported, ${result.updated} refreshed, ${result.scanned} scanned${result.truncated ? ' (100,000 item safety limit reached)' : ''}.`);
      } catch (error) {
        console.error(`Cloudinary ${label} failed: ${error.message}`);
      }
    };
    void syncLibrary('initial sync');
    const syncTimer = setInterval(() => { void syncLibrary('scheduled sync'); }, 20 * 60 * 1000);
    if (typeof syncTimer.unref === 'function') syncTimer.unref();
  })
  .catch(error => console.error(`Database unavailable, storefront will run but checkout is disabled: ${error.message}`));

process.on('SIGTERM', () => { void closeCache().finally(() => process.exit(0)); });
process.on('SIGINT', () => { void closeCache().finally(() => process.exit(0)); });
