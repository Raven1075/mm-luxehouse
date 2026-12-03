const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { sendWebPush } = require('../services/webPush');

const b64u = value => Buffer.from(value).toString('base64url');
const unb64u = value => Buffer.from(value, 'base64url');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
function expand(prk, info, length) {
  let previous = Buffer.alloc(0), result = Buffer.alloc(0), counter = 1;
  while (result.length < length) {
    previous = hmac(prk, Buffer.concat([previous, Buffer.from(info), Buffer.from([counter++])]));
    result = Buffer.concat([result, previous]);
  }
  return result.subarray(0, length);
}

test('Web Push encrypts a payload and signs a valid VAPID authorization token', async () => {
  const vapid = crypto.createECDH('prime256v1'); vapid.generateKeys();
  const client = crypto.createECDH('prime256v1'); client.generateKeys();
  const auth = crypto.randomBytes(16);
  process.env.VAPID_PUBLIC_KEY = b64u(vapid.getPublicKey());
  process.env.VAPID_PRIVATE_KEY = b64u(vapid.getPrivateKey());
  process.env.VAPID_SUBJECT = 'mailto:test@example.com';
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => { request = { url, options }; return { ok: true, status: 201 }; };
  try {
    const payload = { title: 'New order', body: 'MM-123 · Customer · KSh 1,000' };
    const result = await sendWebPush({ endpoint: 'https://push.example.test/subscription', keys: { p256dh: b64u(client.getPublicKey()), auth: b64u(auth) } }, payload);
    assert.deepEqual(result, { sent: true });
    assert.equal(request.options.headers['Content-Encoding'], 'aes128gcm');

    const token = request.options.headers.Authorization.match(/^vapid t=([^,]+), k=/)[1];
    const [header, claims, signature] = token.split('.');
    const publicPoint = vapid.getPublicKey();
    const publicJwk = { kty: 'EC', crv: 'P-256', x: b64u(publicPoint.subarray(1, 33)), y: b64u(publicPoint.subarray(33, 65)) };
    const publicKey = crypto.createPublicKey({ key: publicJwk, format: 'jwk' });
    assert.equal(crypto.verify('sha256', Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, unb64u(signature)), true);

    const body = Buffer.from(request.options.body);
    const salt = body.subarray(0, 16);
    const keyIdLength = body[20];
    const serverPublic = body.subarray(21, 21 + keyIdLength);
    const ciphertext = body.subarray(21 + keyIdLength, -16);
    const tag = body.subarray(-16);
    const shared = client.computeSecret(serverPublic);
    const ikm = expand(hmac(auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), client.getPublicKey(), serverPublic]), 32);
    const prk = hmac(salt, ikm);
    const cek = expand(prk, 'Content-Encoding: aes128gcm\0', 16);
    const nonce = expand(prk, 'Content-Encoding: nonce\0', 12);
    const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(tag);
    const clear = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    assert.equal(clear[clear.length - 1], 2);
    assert.deepEqual(JSON.parse(clear.subarray(0, -1).toString()), payload);
  } finally {
    global.fetch = originalFetch;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  }
});

test('Web Push identifies expired subscriptions for cleanup', async () => {
  const vapid = crypto.createECDH('prime256v1'); vapid.generateKeys();
  const client = crypto.createECDH('prime256v1'); client.generateKeys();
  process.env.VAPID_PUBLIC_KEY = b64u(vapid.getPublicKey());
  process.env.VAPID_PRIVATE_KEY = b64u(vapid.getPrivateKey());
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 410 });
  try {
    const result = await sendWebPush({ endpoint: 'https://push.example.test/expired', keys: { p256dh: b64u(client.getPublicKey()), auth: b64u(crypto.randomBytes(16)) } }, { title: 'Test' });
    assert.deepEqual(result, { expired: true });
  } finally {
    global.fetch = originalFetch;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
  }
});
