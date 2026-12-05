require('dotenv').config({ path: 'backend/.env' });
const mongoose = require('mongoose');
const AdminUser = require('./backend/models/AdminUser');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  const user = await AdminUser.findOne({ email: 'admin@mmluxe.com' }).lean();
  console.log(user ? 'FOUND' : 'NOT_FOUND');
  if (user) {
    console.log(JSON.stringify({
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      shopId: user.shopId ? String(user.shopId) : null
    }, null, 2));
  }
  await mongoose.disconnect();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
