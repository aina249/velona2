'use strict';
// Tests unitaires de la visio Daily, sans réseau ni base : fetch et db sont simulés.
// Lancement : node test/video.test.js
process.env.DAILY_API_KEY = 'cle-de-test';
process.env.DAILY_DOMAIN = 'velona';
const assert = require('assert');
const { config, db } = require('../src/lib/core');
const { buildSecurityHeaders } = require('../src/lib/http');
const video = require('../src/lib/video');

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['OK', name]); } catch (e) { results.push(['ÉCHEC', name, e.stack]); }
}

const MIN = 60000;
const appt = (over = {}) => ({ id: 7, format: 'visio', status: 'confirme', duration_min: 60, starts_at: new Date(Date.now() + 5 * MIN).toISOString(), video_room: null, video_url: null, ...over });
const user = { id: 3, first_name: 'Hery', last_name: 'Rakoto' };

// Simule l'API Daily et garde la trace des appels
function mockDaily(routes) {
  const calls = [];
  global.fetch = async (url, opts) => {
    const path = url.replace('https://api.daily.co/v1', '');
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method: opts.method, path, body, auth: opts.headers.Authorization });
    const h = routes[`${opts.method} ${path.replace(/\/rooms\/.+/, '/rooms/:name')}`];
    const [status, data] = h ? h(body) : [404, { error: 'not-found' }];
    return { ok: status < 300, status, json: async () => data };
  };
  return calls;
}
const roomRoutes = (over = {}) => ({
  'POST /rooms': (b) => [200, { name: b.name, url: `https://velona.daily.co/${b.name}` }],
  'POST /meeting-tokens': () => [200, { token: 'jeton-123' }],
  'DELETE /rooms/:name': () => [200, { deleted: true }],
  ...over,
});
const status = async (p) => { try { await p; return 'ok'; } catch (e) { return e.status; } };

(async () => {
  console.error = () => {}; // les erreurs attendues ne polluent pas la sortie

  await test('Refus : rendez-vous au cabinet, annulé ou inexistant', async () => {
    assert.strictEqual(await status(video.joinAppointment(appt({ format: 'cabinet' }), user)), 400);
    assert.strictEqual(await status(video.joinAppointment(appt({ status: 'annule' }), user)), 400);
    assert.strictEqual(await status(video.joinAppointment(null, user)), 404);
  });

  await test('Salle fermée plus de 15 min avant, heure d\'ouverture renvoyée', async () => {
    const a = appt({ starts_at: new Date(Date.now() + 60 * MIN).toISOString() });
    try { video.checkJoinable(a); assert.fail('aurait dû refuser'); } catch (e) {
      assert.strictEqual(e.status, 425);
      assert.strictEqual(e.details.opens_at, new Date(new Date(a.starts_at).getTime() - 15 * MIN).toISOString());
    }
  });

  await test('Salle fermée 30 min après la fin', async () => {
    assert.strictEqual(await status(video.joinAppointment(appt({ starts_at: new Date(Date.now() - 100 * MIN).toISOString() }), user)), 410);
  });

  await test('Sans clé Daily : 503 explicite', async () => {
    const saved = config.daily.apiKey; config.daily.apiKey = '';
    try { assert.strictEqual(await status(video.joinAppointment(appt(), user)), 503); } finally { config.daily.apiKey = saved; }
  });

  await test('Première entrée : salle privée créée puis jeton nominatif', async () => {
    const calls = mockDaily(roomRoutes());
    db.one = async (sql, p) => ({ video_room: p[0], video_url: p[1] });
    const a = appt();
    const out = await video.joinAppointment(a, user, { owner: true });
    assert.strictEqual(calls.length, 2);
    const [room, tok] = calls;
    assert.strictEqual(room.auth, 'Bearer cle-de-test');
    assert.strictEqual(room.body.privacy, 'private');
    assert.ok(room.body.name.startsWith('velona-7-'));
    const closes = Math.floor((new Date(a.starts_at).getTime() + 90 * MIN) / 1000);
    assert.strictEqual(room.body.properties.exp, closes);
    assert.strictEqual(tok.body.properties.room_name, room.body.name);
    assert.strictEqual(tok.body.properties.user_name, 'Hery Rakoto');
    assert.strictEqual(tok.body.properties.is_owner, true);
    assert.strictEqual(tok.body.properties.exp, closes);
    assert.strictEqual(out.url, `https://velona.daily.co/${room.body.name}?t=jeton-123`);
  });

  await test('Salle existante : pas de nouvelle création, client non hôte', async () => {
    const calls = mockDaily(roomRoutes());
    const out = await video.joinAppointment(appt({ video_room: 'velona-7-abc', video_url: 'https://velona.daily.co/velona-7-abc' }), user);
    assert.deepStrictEqual(calls.map((c) => c.path), ['/meeting-tokens']);
    assert.strictEqual(calls[0].body.properties.is_owner, false);
    assert.ok(out.url.startsWith('https://velona.daily.co/velona-7-abc?t='));
  });

  await test('Deux entrées simultanées : la salle en double est supprimée', async () => {
    const calls = mockDaily(roomRoutes());
    db.one = async (sql) => (sql.startsWith('UPDATE') ? null : { video_room: 'velona-7-gagnant', video_url: 'https://velona.daily.co/velona-7-gagnant' });
    const out = await video.joinAppointment(appt(), user);
    await new Promise((r) => setImmediate(r));
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.path.startsWith('/rooms/velona-7-')));
    assert.ok(out.url.startsWith('https://velona.daily.co/velona-7-gagnant?t='));
  });

  await test('Panne Daily : 502, la clé API n\'apparaît pas dans le message', async () => {
    mockDaily(roomRoutes({ 'POST /rooms': () => [500, { error: 'boom' }] }));
    try { await video.joinAppointment(appt(), user); assert.fail(); } catch (e) {
      assert.strictEqual(e.status, 502); assert.ok(!e.message.includes('cle-de-test'));
    }
  });

  await test('Salle sur un domaine inattendu refusée', async () => {
    mockDaily(roomRoutes({ 'POST /rooms': (b) => [200, { name: b.name, url: `https://pirate.example/${b.name}` }] }));
    db.one = async (sql, p) => ({ video_room: p[0], video_url: p[1] });
    assert.strictEqual(await status(video.joinAppointment(appt(), user)), 502);
  });

  await test('En-têtes : iframe et caméra/micro limités au domaine Daily', async () => {
    const h = buildSecurityHeaders(video.videoOrigin());
    assert.ok(h['Content-Security-Policy'].includes('frame-src https://velona.daily.co https://www.google.com'));
    assert.ok(h['Permissions-Policy'].includes('camera=(self "https://velona.daily.co")'));
    assert.ok(h['Permissions-Policy'].includes('microphone=(self "https://velona.daily.co")'));
    const none = buildSecurityHeaders(null);
    assert.ok(none['Content-Security-Policy'].includes('frame-src https://www.google.com https://maps.google.com;'));
    assert.strictEqual(buildSecurityHeaders('javascript:alert(1)')['Permissions-Policy'], none['Permissions-Policy']);
  });

  await test('Lien des e-mails vers la page Vélona', async () => {
    assert.strictEqual(video.joinLink(42), `${config.appUrl.replace(/\/$/, '')}/app/visio/42`);
  });

  for (const [s, n, e] of results) console.log(`${s === 'OK' ? '✔' : '✘'} ${n}${e ? '\n   ' + e : ''}`);
  const failed = results.filter((r) => r[0] !== 'OK').length;
  console.log(`\n${results.length - failed}/${results.length} tests réussis`);
  await db.pool.end().catch(() => {});
  process.exit(failed ? 1 : 0);
})();
