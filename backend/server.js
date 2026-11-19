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
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: true }));

const requireDatabase = (req, res, next) => mongoose.connection.readyState === 1 ? next() : res.status(503).json({ error: 'database_unavailable', message: 'The database is temporarily unavailable. Wait for the backend to reconnect, then retry.' });

app.get('/favicon.ico', (req, res) => res.sendFile(logoPath));
app.get('/api/health', (req, res) => res.json({ status: 'ok', app: 'M&M Luxe House', database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable', cache: process.env.REDIS_URL ? 'redis-configured' : 'disabled' }));
app.use('/api/delivery', requireDatabase, require('./routes/delivery'));
app.use('/api/orders', requireDatabase, require('./routes/orders'));
app.use('/api/catalogue', requireDatabase, require('./routes/catalogue'));
app.use('/api/admin/auth', requireDatabase, require('./routes/auth'));
app.use('/api/admin/users', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminUsers'));
app.use('/api/admin/catalogue', requireDatabase, require('./middleware/adminAuth').requireAdmin, require('./routes/adminCatalogue'));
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
  .then(async () => { const added = await seedDeliveryLocations(); await connectCache(); console.log(`Database connected. Delivery locations ready${added ? ` (${added} added)` : ''}.`); })
  .catch(error => console.error(`Database unavailable, storefront will run but checkout is disabled: ${error.message}`));

process.on('SIGTERM', () => { void closeCache().finally(() => process.exit(0)); });
process.on('SIGINT', () => { void closeCache().finally(() => process.exit(0)); });
