const crypto = require('node:crypto');

const b64u = value => Buffer.from(value).toString('base64url');
const fromB64u = value => Buffer.from(String(value || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
function hkdfExpand(prk, info, length) {
  let previous = Buffer.alloc(0), output = Buffer.alloc(0), counter = 1;
  while (output.length < length) {
    previous = hmac(prk, Buffer.concat([previous, Buffer.from(info), Buffer.from([counter++])]));
    output = Buffer.concat([output, previous]);
  }
  return output.subarray(0, length);
}
function vapidConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) throw new Error('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be configured.');
  return { publicKey, privateKey };
}
function privateJwk(d, publicKey) {
  const point = crypto.ECDH.convertKey(fromB64u(publicKey), 'prime256v1', undefined, undefined, 'uncompressed');
  return crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(point.subarray(1, 33)), y: b64u(point.subarray(33, 65)) }, format: 'jwk' });
}
function vapidToken(endpoint) {
  const { publicKey, privateKey } = vapidConfig();
  const audience = new URL(endpoint).origin;
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = b64u(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: process.env.VAPID_SUBJECT || 'mailto:orders@mmluxe.co.ke' }));
  const unsigned = `${header}.${payload}`;
  const key = privateJwk(fromB64u(privateKey), publicKey);
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${b64u(signature)}`;
}
function encryptPayload(subscription, payload) {
  const clientPublic = fromB64u(subscription.keys.p256dh);
  const authSecret = fromB64u(subscription.keys.auth);
  if (clientPublic.length !== 65 || authSecret.length < 16) throw new Error('Invalid push subscription keys.');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const serverPublic = ecdh.getPublicKey();
  const sharedSecret = ecdh.computeSecret(clientPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), clientPublic, serverPublic]);
  const ikm = hkdfExpand(hmac(authSecret, sharedSecret), keyInfo, 32);
  const salt = crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hkdfExpand(prk, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = hkdfExpand(prk, 'Content-Encoding: nonce\0', 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const clear = Buffer.concat([Buffer.from(JSON.stringify(payload)), Buffer.from([2])]);
  const encrypted = Buffer.concat([cipher.update(clear), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = serverPublic.length;
  return Buffer.concat([header, serverPublic, encrypted]);
}

async function sendWebPush(subscription, payload) {
  const endpoint = new URL(subscription.endpoint);
  if (endpoint.protocol !== 'https:') throw new Error('Push endpoint must use HTTPS.');
  const body = encryptPayload(subscription, payload);
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      TTL: '86400',
      Urgency: 'high',
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      Authorization: `vapid t=${vapidToken(subscription.endpoint)}, k=${vapidConfig().publicKey}`
    },
    body
  });
  if (response.status === 404 || response.status === 410) return { expired: true };
  if (!response.ok) throw new Error(`Push service returned HTTP ${response.status}.`);
  return { sent: true };
}

module.exports = { sendWebPush, vapidConfig };
