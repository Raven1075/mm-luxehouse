require('dotenv').config({ path: './backend/.env' });
const mongoose = require('mongoose');
const AdminUser = require('./backend/models/AdminUser');
const { hashPassword } = require('./backend/services/adminAuth');
const fs = require('fs');

(async () => {
  try {
    const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || 'admin@mmluxe.com').trim().toLowerCase();
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || 'AdminMMLuxe2025!';
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
    const user = await AdminUser.findOne({ email });
    const result = { email, hasUser: !!user, passwordLength: password.length, active: user ? user.active : null };
    if (!user) {
      fs.writeFileSync('./debug-reset-admin-output.txt', JSON.stringify({ ...result, status: 'missing_user' }, null, 2));
      console.log('missing_user');
      process.exitCode = 0;
      return;
    }
    user.passwordHash = await hashPassword(password);
    user.active = true;
    await user.save();
    fs.writeFileSync('./debug-reset-admin-output.txt', JSON.stringify({ ...result, updated: true, status: 'updated' }, null, 2));
    console.log('updated');
  } catch (error) {
    fs.writeFileSync('./debug-reset-admin-output.txt', JSON.stringify({ status: 'error', message: error && error.message }, null, 2));
    console.error(error && error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
