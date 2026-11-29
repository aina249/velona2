'use strict';
// Notifications push Web (sans dépendance) :
//  - chiffrement du contenu « aes128gcm » (RFC 8188 / RFC 8291),
//  - authentification du serveur auprès du service push par jeton VAPID (RFC 8292).
// Clés : `npm run push:keys` puis VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT dans .env.
// Sans ces variables, l'envoi est simplement ignoré.

const crypto = require('crypto');
const { db } = require('./core');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => Buffer.from(String(s || ''), 'base64url');

// Services push des navigateurs (Chrome/Edge/Android, Firefox, Safari/iOS, Windows).
// Le serveur n'envoie jamais de requête ailleurs : un abonnement ne peut pas servir à viser une adresse interne.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

function vapid() {
  const pub = process.env.VAPID_PUBLIC_KEY || '';
  const priv = process.env.VAPID_PRIVATE_KEY || '';
  if (!pub || !priv) return null;
  const p = fromB64u(pub);
  if (p.length !== 65 || p[0] !== 4 || fromB64u(priv).length !== 32) return null;
  return { publicKey: pub, privateKey: priv, subject: process.env.VAPID_SUBJECT || 'mailto:contact@velona.mg' };
}

const isConfigured = () => !!vapid();
const publicKey = () => (vapid() || {}).publicKey || null;

function generateVapidKeys() {
  const { privateKey, publicKey: pk } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = pk.export({ format: 'jwk' });
  return {
    publicKey: b64u(Buffer.concat([Buffer.from([4]), fromB64u(jwk.x), fromB64u(jwk.y)])),
    privateKey: privateKey.export({ format: 'jwk' }).d,
  };
}

// Jeton VAPID : JWT ES256 signé avec la clé privée du serveur, valable 12 h, pour l'origine du service push
function vapidHeader(endpoint, keys, now = Date.now()) {
  const pub = fromB64u(keys.publicKey);
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } });
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: keys.subject }));
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${keys.publicKey}`;
}

// Chiffrement RFC 8291. `salt` et `senderPrivateKey` ne sont passés que par les tests (vecteur officiel).
function encrypt(payload, sub, { salt = crypto.randomBytes(16), senderPrivateKey } = {}) {
  const uaPublic = fromB64u(sub.p256dh);
  const authSecret = fromB64u(sub.auth);
  const ecdh = crypto.createECDH('prime256v1');
  if (senderPrivateKey) ecdh.setPrivateKey(fromB64u(senderPrivateKey)); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const hkdf = (ikm, s, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, len));
  const ikm = hkdf(shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  // Un seul enregistrement : contenu suivi du délimiteur 0x02 (dernier enregistrement), sans bourrage
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head, 0); head.writeUInt32BE(4096, 16); head[20] = asPublic.length;
  return Buffer.concat([head, asPublic, body]);
}

function validSubscription(s) {
  if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 1000) return false;
  let u;
  try { u = new URL(s.endpoint); } catch (_) { return false; }
  if (u.protocol !== 'https:' || !PUSH_HOSTS.some((re) => re.test(u.hostname))) return false;
  const p = fromB64u(s.keys && s.keys.p256dh);
  return p.length === 65 && p[0] === 4 && fromB64u(s.keys.auth).length === 16;
}

// Envoie un message à un abonnement. Renvoie false si l'abonnement n'existe plus (à supprimer).
async function sendOne(sub, message, keys) {
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidHeader(sub.endpoint, keys),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: String(message.ttl || 24 * 3600), Urgency: message.urgency || 'normal',
      ...(message.tag ? { Topic: message.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
    },
    body: encrypt(JSON.stringify({ title: message.title, body: message.body, url: message.url || '/', tag: message.tag }), sub),
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 404 || res.status === 410) return false;
  if (!res.ok) throw new Error(`service push ${res.status}`);
  return true;
}

// Le contenu reste volontairement général (écran verrouillé) : jamais de donnée de santé ni de texte de message.
async function sendToUsers(userIds, message) {
  const keys = vapid();
  if (!keys || !userIds.length) return;
  const subs = await db.many(`SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s.user_id
    WHERE s.user_id = ANY($1::int[]) AND u.active`, [userIds]);
  await Promise.all(subs.map(async (s) => {
    try {
      if (await sendOne(s, message, keys)) await db.query('UPDATE push_subscriptions SET last_used_at = now() WHERE id = $1', [s.id]);
      else await db.query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]);
    } catch (e) { console.error('[push]', e.message); }
  }));
}

// N'attend pas l'envoi (ne bloque pas la réponse HTTP)
function push(userId, message) { sendToUsers([userId], message).catch((e) => console.error('[push]', e.message)); }
function pushRole(role, message) {
  db.many('SELECT id FROM users WHERE role = $1 AND active', [role])
    .then((rows) => sendToUsers(rows.map((r) => r.id), message))
    .catch((e) => console.error('[push]', e.message));
}

module.exports = { isConfigured, publicKey, generateVapidKeys, vapidHeader, encrypt, validSubscription, sendToUsers, push, pushRole };

if (require.main === module && process.argv.includes('--keys')) {
  const k = generateVapidKeys();
  console.log(`# À copier dans server/.env (la clé privée ne doit jamais quitter le serveur)\nVAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\nVAPID_SUBJECT=mailto:contact@velona.mg`);
}
