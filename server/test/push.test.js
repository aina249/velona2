'use strict';
// Tests unitaires des notifications push (sans réseau ni serveur) : node test/push.test.js
const assert = require('assert');
const crypto = require('crypto');
const push = require('../src/lib/push');

const results = [];
function test(name, fn) {
  try { fn(); results.push(['OK', name]); } catch (e) { results.push(['ÉCHEC', name, e.message]); }
}

test('Chiffrement conforme au vecteur officiel RFC 8291 (annexe A)', () => {
  const out = push.encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), senderPrivateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' });
  assert.strictEqual(out.toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('Chiffrement aléatoire : deux envois du même message diffèrent', () => {
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const sub = { p256dh: ua.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
  assert.notStrictEqual(push.encrypt('x', sub).toString('hex'), push.encrypt('x', sub).toString('hex'));
});

test('Clés VAPID générées valides', () => {
  const k = push.generateVapidKeys();
  assert.strictEqual(Buffer.from(k.publicKey, 'base64url').length, 65);
  assert.strictEqual(Buffer.from(k.privateKey, 'base64url').length, 32);
});

test('Jeton VAPID : signature ES256 vérifiable, audience = origine du service push', () => {
  const k = push.generateVapidKeys();
  const h = push.vapidHeader('https://fcm.googleapis.com/fcm/send/abc', { ...k, subject: 'mailto:test@velona.test' });
  const [, jwt, key] = h.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.strictEqual(key, k.publicKey);
  const [head, claims, sig] = jwt.split('.');
  const c = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.strictEqual(c.aud, 'https://fcm.googleapis.com');
  assert.ok(c.exp > Date.now() / 1000 && c.exp <= Date.now() / 1000 + 24 * 3600, 'expiration ≤ 24 h (RFC 8292)');
  const pub = Buffer.from(k.publicKey, 'base64url');
  const verifier = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: verifier, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('Abonnement : seuls les services push connus en HTTPS sont acceptés', () => {
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const keys = { p256dh: ua.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
  assert.ok(push.validSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys }));
  assert.ok(push.validSubscription({ endpoint: 'https://web.push.apple.com/QGx', keys }));
  assert.ok(push.validSubscription({ endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/x', keys }));
  assert.ok(!push.validSubscription({ endpoint: 'http://fcm.googleapis.com/fcm/send/abc', keys }), 'HTTP refusé');
  assert.ok(!push.validSubscription({ endpoint: 'https://127.0.0.1/admin', keys }), 'adresse interne refusée');
  assert.ok(!push.validSubscription({ endpoint: 'https://fcm.googleapis.com.evil.test/x', keys }), 'faux domaine refusé');
  assert.ok(!push.validSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { ...keys, auth: 'court' } }), 'clé auth invalide');
});

for (const r of results) console.log(r[0].padEnd(6), r[1], r[2] ? '→ ' + r[2] : '');
const failed = results.filter((r) => r[0] !== 'OK').length;
console.log(`\n${results.length - failed}/${results.length} tests réussis`);
process.exit(failed ? 1 : 0);
