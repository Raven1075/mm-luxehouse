const crypto = require('node:crypto');
const ecdh = crypto.createECDH('prime256v1');
ecdh.generateKeys();
console.log('Add these values to the Render backend environment. Keep the private key secret.');
console.log(`VAPID_PUBLIC_KEY=${ecdh.getPublicKey().toString('base64url')}`);
console.log(`VAPID_PRIVATE_KEY=${ecdh.getPrivateKey().toString('base64url')}`);
console.log('VAPID_SUBJECT=mailto:orders@mmluxe.co.ke');
