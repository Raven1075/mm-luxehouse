const express = require('express');
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { seedDeliveryLocations } = require('./services/seed');
const { connectCache, closeCache, isRedisReady } = require('./services/cache');
const optimizedAssets = require('./middleware/optimizedAssets');
const { getProductSeo, escapeHtml, renderProductFallback } = require('./services/productSeo');

const app = express();
// Render terminates TLS at one trusted reverse-proxy hop. This makes req.ip
// reflect the client address used by administrator login throttling.
app.set('trust proxy', 1);
const frontendDir = path.join(__dirname, '../frontend');
const logoPath = path.join(frontendDir, 'assets/images/favicon.png');
const indexPath = path.join(frontendDir, 'index.html');
const allowedOrigins = (process.env.ADMIN_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.disable('x-powered-by');
app.use((req, res, next) => {
  const origin = req.headers.origin;
  // Same-origin requests and non-browser clients need no CORS grant. Cross-origin
  // Admin requests are denied unless their exact origin is explicitly configured.
  if (origin) {
    const normalizedOrigin = String(origin).replace(/\/$/, '');
    if (!allowedOrigins.includes(normalizedOrigin)) {
      return res.status(403).json({ error: 'origin_not_allowed', message: 'This application origin is not authorized.' });
    }
    res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Shop-Id');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
// Product SEO imports contain dozens of records; allow a bounded multi-megabyte JSON payload.
app.use(express.json({ limit: '5mb', verify: (req, res, buffer) => { req.rawBody = Buffer.from(buffer); } }));
app.use(express.urlencoded({ extended: true }));

const requireDatabase = (req, res, next) => mongoose.connection.readyState === 1 ? next() : res.status(503).json({ error: 'database_unavailable', message: 'The database is temporarily unavailable. Wait for the backend to reconnect, then retry.' });

app.get('/favicon.ico', (req, res) => res.sendFile(logoPath));
app.get('/api/health', (req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  let cloudinaryConfigured = false;
  try {
    require('./services/cloudinaryLibrary').getCloudinaryConfig();
    cloudinaryConfigured = true;
  } catch (_) { /* Health output reports configuration state, never secret values. */ }
  res.json({
    status: databaseReady ? 'ok' : 'degraded',
    app: 'M&M Luxe House',
    database: databaseReady ? 'connected' : 'unavailable',
    databaseState: mongoose.connection.readyState,
    cloudinary: cloudinaryConfigured ? 'configured' : 'missing_configuration',
    cache: isRedisReady() ? 'redis' : 'memory'
  });
});
app.use('/api/delivery', requireDatabase, require('./routes/delivery'));
const ordersRouter = require('./routes/orders');
app.use('/api/orders', requireDatabase, ordersRouter);

app.use('/api/catalogue', requireDatabase, require('./routes/catalogue'));
app.use('/api/seo', requireDatabase, require('./routes/seo'));

// WhatsApp/social preview endpoint. Social crawlers do not execute the storefront
// JavaScript, so return product Open Graph tags directly from the database.
app.get('/share/product/:id', requireDatabase, async (req, res, next) => {
  try {
    const Product = require('./models/Product');
    const rawId = String(req.params.id || '');
    const legacyId = Number(rawId);
    const query = Number.isSafeInteger(legacyId) && legacyId > 0 ? { legacyId } : { slug: rawId.toLowerCase() };
    const product = await Product.findOne({ shopId: null, ...query, archived: { $ne: true } }).lean();
    if (!product) return res.status(404).send('Product not found.');
    const apiOrigin = `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
    const storefrontOrigin = String(process.env.STOREFRONT_BASE_URL || 'https://mmluxe.co.ke').replace(/\/+$/, '');
    const productUrl = `${storefrontOrigin}/product.html?slug=${encodeURIComponent(product.slug || '')}`;
    const rawImage = (Array.isArray(product.images) && product.images[0]) || product.image || '';
    const imageUrl = rawImage ? (/^https?:\/\//i.test(rawImage) ? rawImage : new URL(rawImage.replace(/^\//, ''), `${apiOrigin}/`).href) : `${apiOrigin}/assets/images/mm-luxe-house-logo.png`;
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
    const title = product.seoTitle || `${product.name} | M&M Luxe House Kenya`;
    const description = String(product.metaDescription || product.seoDescription || product.description || `Discover ${product.name} at M&M Luxe House in Kenya.`).replace(/\s+/g, ' ').slice(0, 170);
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(productUrl)}"><meta property="og:type" content="product"><meta property="og:site_name" content="M&M Luxe House"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(productUrl)}"><meta property="og:image" content="${escapeHtml(imageUrl)}"><meta property="og:image:alt" content="${escapeHtml(product.imageAltText || product.name)}"><meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=${escapeHtml(productUrl)}"></head><body><p>Opening <a href="${escapeHtml(productUrl)}">${escapeHtml(product.name)}</a> at M&amp;M Luxe House…</p><script>location.replace(${JSON.stringify(productUrl)});</script></body></html>`);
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

// The public /admin route intentionally serves an isolated, fictional decoy UI.
// The real Admin is hosted separately and is not referenced from this route.
app.get(['/admin', '/admin/'], (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.sendFile(path.join(frontendDir, 'admin.html'));
});

// Return product metadata, structured data and meaningful product content in the
// initial HTML response. Search crawlers should not have to wait for client JS to
// discover the product name, description, image, price or canonical URL.
app.get('/product.html', async (req, res, next) => {
  try {
    const templatePath = path.join(frontendDir, 'product.html');
    if (mongoose.connection.readyState !== 1) return res.sendFile(templatePath);
    const rawSlug = String(req.query.slug || '').trim().toLowerCase();
    const rawId = String(req.query.id || '').trim();
    if (!rawSlug && !rawId) return res.sendFile(templatePath);
    const Product = require('./models/Product');
    const lookup = rawSlug ? { slug: rawSlug } : { legacyId: Number(rawId) };
    const product = await Product.findOne({ shopId: null, archived: { $ne: true }, ...lookup })
      .populate('categoryId', 'name').populate('brandId', 'name').lean();
    if (!product) return res.status(404).sendFile(templatePath);

    const storefrontBase = String(process.env.STOREFRONT_BASE_URL || 'https://mmluxe.co.ke').replace(/\/+$/, '');
    const apiOrigin = `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
    const toPublicImage = value => {
      const raw = String(value || '').trim();
      if (!raw) return '';
      if (/^https?:\/\//i.test(raw)) return raw;
      if (raw.startsWith('/uploads/')) return new URL(raw, `${apiOrigin}/`).href;
      return new URL(raw.replace(/^\//, ''), `${storefrontBase}/`).href;
    };
    const sourceImages = (Array.isArray(product.images) && product.images.length ? product.images : [product.image]).map(toPublicImage).filter(Boolean);
    const seoProduct = { ...product, images: sourceImages, image: sourceImages[0] || '', category: product.categoryId?.name || '', brand: product.brandId?.name || product.brand || '' };
    const seo = getProductSeo(seoProduct, storefrontBase);
    const fsPromises = fs.promises;
    let html = await fsPromises.readFile(templatePath, 'utf8');
    const title = escapeHtml(seo.title);
    const description = escapeHtml(seo.description);
    const image = escapeHtml(seo.images[0] || '');
    const headMarkup = [
      `<title>${title}</title>`,
      `<meta name="description" content="${description}">`,
      `<meta name="robots" content="index,follow,max-image-preview:large">`,
      `<link rel="canonical" href="${escapeHtml(seo.canonicalUrl)}">`,
      `<meta property="og:type" content="product">`,
      `<meta property="og:site_name" content="M&amp;M Luxe House">`,
      `<meta property="og:title" content="${title}">`,
      `<meta property="og:description" content="${description}">`,
      `<meta property="og:url" content="${escapeHtml(seo.canonicalUrl)}">`,
      image ? `<meta property="og:image" content="${image}"><meta property="og:image:alt" content="${escapeHtml(seo.imageAlt)}">` : '',
      `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">`,
      image ? `<meta name="twitter:image" content="${image}">` : '',
      `<script type="application/ld+json" id="serverProductStructuredData">${JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c')}</script>`,
      `<script type="application/ld+json" id="serverProductBreadcrumbs">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${storefrontBase}/` },
        { '@type': 'ListItem', position: 2, name: 'Shop', item: `${storefrontBase}/products.html` },
        ...(seo.category ? [{ '@type': 'ListItem', position: 3, name: seo.category, item: `${storefrontBase}/products.html` }, { '@type': 'ListItem', position: 4, name: seo.name, item: seo.canonicalUrl }] : [{ '@type': 'ListItem', position: 3, name: seo.name, item: seo.canonicalUrl }])
      ] }).replace(/</g, '\\u003c')}</script>`
    ].filter(Boolean).join('');
    html = html.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<meta name="description"[^>]*>/i, '').replace(/<meta name="robots"[^>]*>/i, '').replace(/<link rel="canonical"[^>]*>/i, '');
    html = html.replace('</head>', `${headMarkup}</head>`);
    html = html.replace('<main id="productPage"></main>', renderProductFallback(seoProduct, seo));
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.type('html').send(html);
  } catch (error) { next(error); }
});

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
  if (error && (error.type === 'entity.too.large' || error.status === 413)) return res.status(413).json({ message: 'The import request is larger than the server limit. Use the CSV import or split the file into smaller batches.' });
  console.error(error);
  res.status(error.status || 500).json({ message: error.status ? error.message : 'Something went wrong. Please try again.' });
});

if (!allowedOrigins.length) console.warn('ADMIN_ORIGINS is empty: cross-origin Admin browser requests are blocked until the exact Admin URL is configured.');

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI;

app.listen(PORT, () => console.log(`M&M Luxe House running at http://localhost:${PORT}`));

let databaseInitializationComplete = false;
let cloudinarySyncTimer = null;
let paystackWebhookWorkerTimer = null;
let cloudinarySyncInFlight = false;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function syncCloudinaryLibrary(label) {
  if (cloudinarySyncInFlight || mongoose.connection.readyState !== 1) return;
  cloudinarySyncInFlight = true;
  try {
    const { getCloudinaryConfig, syncCloudinaryAssets } = require('./services/cloudinaryLibrary');
    getCloudinaryConfig();
    const result = await syncCloudinaryAssets({ shopId: null, maxAssets: 100000 });
    console.log(`Cloudinary ${label}: ${result.imported} imported, ${result.updated} refreshed, ${result.scanned} scanned${result.truncated ? ' (100,000 item safety limit reached)' : ''}.`);
  } catch (error) {
    console.error(`Cloudinary ${label} failed: ${error.message}`);
  } finally {
    cloudinarySyncInFlight = false;
  }
}

async function initializeDatabaseFeatures() {
  if (databaseInitializationComplete) return;
  try {
    const added = await seedDeliveryLocations();
    // Ensure the persistent administrator login limiter's unique and TTL indexes exist.
    await require('./models/AdminLoginAttempt').init();
    // Ensure secure email-tracking token lookups are indexed before new orders arrive.
    await require('./models/Order').collection.createIndex({ trackingTokenHash: 1 }, { unique: true, sparse: true });
    await connectCache();
    console.log(`Database connected. Delivery locations ready${added ? ` (${added} added)` : ''}.`);
    databaseInitializationComplete = true;
    void ordersRouter.processPendingPaystackWebhooks().catch(error => console.error(`[paystack] startup webhook recovery failed: ${error.message}`));
    if (!paystackWebhookWorkerTimer) {
      paystackWebhookWorkerTimer = setInterval(() => {
        if (mongoose.connection.readyState === 1) {
          void ordersRouter.processPendingPaystackWebhooks().catch(error => console.error(`[paystack] scheduled webhook worker failed: ${error.message}`));
        }
      }, 15000);
      if (typeof paystackWebhookWorkerTimer.unref === 'function') paystackWebhookWorkerTimer.unref();
    }
    void syncCloudinaryLibrary('initial sync');
    if (!cloudinarySyncTimer) {
      cloudinarySyncTimer = setInterval(() => void syncCloudinaryLibrary('scheduled sync'), 20 * 60 * 1000);
      if (typeof cloudinarySyncTimer.unref === 'function') cloudinarySyncTimer.unref();
    }
  } catch (error) {
    console.error(`Database initialization task failed: ${error.message}`);
  }
}

async function connectDatabaseWithRetry() {
  if (!MONGODB_URI) {
    console.error('MONGODB_URI is missing. Add it to the Render backend environment; database connection will be retried.');
  }
  while (true) {
    if (mongoose.connection.readyState === 1) {
      await initializeDatabaseFeatures();
      return;
    }
    try {
      if (!MONGODB_URI) throw new Error('MONGODB_URI is not configured.');
      console.log('Connecting to MongoDB Atlas…');
      await mongoose.connect(MONGODB_URI, {
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
        maxPoolSize: 10
      });
      console.log('MongoDB connection established.');
      await initializeDatabaseFeatures();
      return;
    } catch (error) {
      console.error(`MongoDB connection failed: ${error.message}. Retrying in 5 seconds.`);
      await wait(5000);
    }
  }
}

mongoose.connection.on('disconnected', () => console.warn('MongoDB connection lost; Mongoose will attempt to reconnect.'));
mongoose.connection.on('reconnected', () => console.log('MongoDB connection restored.'));
void connectDatabaseWithRetry();

process.on('SIGTERM', () => { void closeCache().finally(() => process.exit(0)); });
process.on('SIGINT', () => { void closeCache().finally(() => process.exit(0)); });
