const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config();

const { seedDeliveryLocations } = require('./services/seed');

const app = express();
const frontendDir = path.join(__dirname, '../frontend');
const logoPath = path.join(frontendDir, 'assets/images/mm-luxe-house-logo.png');
const indexPath = path.join(frontendDir, 'index.html');

app.disable('x-powered-by');
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: true }));

const requireDatabase = (req, res, next) => mongoose.connection.readyState === 1 ? next() : res.status(503).json({ error: 'database_unavailable', message: 'The ordering service is temporarily unavailable.' });

app.get('/favicon.ico', (req, res) => res.sendFile(logoPath));
app.get('/api/health', (req, res) => res.json({ status: 'ok', app: 'M&M Luxe House', database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable' }));
app.use('/api/delivery', requireDatabase, require('./routes/delivery'));
app.use('/api/orders', requireDatabase, require('./routes/orders'));
app.use('/api/admin', requireDatabase, require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ message: 'Not found.' }));
app.use(express.static(frontendDir));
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
  .then(async () => { const added = await seedDeliveryLocations(); console.log(`Database connected. Delivery locations ready${added ? ` (${added} added)` : ''}.`); })
  .catch(error => console.error(`Database unavailable, storefront will run but checkout is disabled: ${error.message}`));
