'use strict';
// Abonnement aux notifications push (tous rôles connectés)
const { db, v } = require('../lib/core');
const { HttpError } = require('../lib/http');
const { requireAuth } = require('../lib/auth');
const push = require('../lib/push');

const MAX_DEVICES = 10;

module.exports = (r) => {
  r.get('/api/push/config', async () => ({ enabled: push.isConfigured(), public_key: push.publicKey() }));

  r.post('/api/push/subscribe', requireAuth(), async (req) => {
    if (!push.isConfigured()) throw new HttpError(503, 'Les notifications ne sont pas encore configurées');
    const s = req.body;
    if (!push.validSubscription(s)) throw new HttpError(400, 'Abonnement invalide');
    // Un même appareil passe à l'utilisateur connecté (changement de compte sur le téléphone)
    await db.query(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
      ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, created_at = now()`,
    [req.user.id, s.endpoint, s.keys.p256dh, s.keys.auth]);
    await db.query(`DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN
      (SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2)`, [req.user.id, MAX_DEVICES]);
    return { ok: true };
  });

  r.post('/api/push/unsubscribe', requireAuth(), async (req) => {
    const endpoint = v.str(req.body.endpoint, 'abonnement', { required: true, max: 1000 });
    await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, req.user.id]);
    return { ok: true };
  });

  r.post('/api/push/test', requireAuth(), async (req) => {
    const n = await db.one('SELECT count(*)::int AS n FROM push_subscriptions WHERE user_id = $1', [req.user.id]);
    if (!n.n) throw new HttpError(400, 'Aucun appareil abonné');
    await push.sendToUsers([req.user.id], { title: 'Vélona', body: 'Les notifications fonctionnent sur cet appareil.', url: '/', tag: 'test' });
    return { ok: true, devices: n.n };
  });
};
