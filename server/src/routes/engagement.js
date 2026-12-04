'use strict';
// Fonctionnalités d'accompagnement : fiches conseils, liste d'attente des rendez-vous, notes des plats livrés.
const { db, v, todayLocal, addDays } = require('../lib/core');
const { HttpError } = require('../lib/http');
const { requireAuth } = require('../lib/auth');
const { pushRole } = require('../lib/push');
const { notifyWaitlist } = require('../lib/waitlist');
const { mondayOf } = require('../lib/core');
const achievements = require('../lib/achievements');
const messages = require('../lib/messages');

// Habitudes proposées au client. `axes` : questions du test de vitalité (0 à 11) qu'elles aident à améliorer.
const HABITS = [
  { code: 'eau', label: 'Boire 1,5 L d’eau', axes: [4] },
  { code: 'legumes', label: 'Des légumes à chaque repas', axes: [3] },
  { code: 'marche', label: 'Marcher 30 minutes', axes: [8, 0] },
  { code: 'petitdej', label: 'Prendre un vrai petit-déjeuner', axes: [2] },
  { code: 'horaires', label: 'Trois repas à heures régulières', axes: [1, 0] },
  { code: 'sucre', label: 'Pas de boisson sucrée', axes: [5] },
  { code: 'friture', label: 'Pas de friture aujourd’hui', axes: [6] },
  { code: 'collation', label: 'Une collation saine au lieu de grignoter', axes: [11] },
  { code: 'coucher', label: 'Se coucher à heure fixe', axes: [7] },
  { code: 'calme', label: 'Manger au calme, sans écran', axes: [9, 10] },
];
const HABIT_TOPICS = ['énergie', 'repas réguliers', 'petit-déjeuner', 'légumes et fruits', 'hydratation', 'boissons sucrées', 'fritures',
  'sommeil', 'activité physique', 'stress', 'digestion', 'grignotage'];
const MAX_HABITS = 3;

// Habitudes suggérées : celles qui travaillent les axes les plus faibles du dernier test de vitalité
async function habitSuggestions(clientId) {
  const test = await db.one('SELECT answers FROM vitality_tests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [clientId]);
  const why = new Map();
  if (test && Array.isArray(test.answers)) {
    const weak = test.answers.map((score, axis) => ({ score, axis })).filter((a) => a.score < 3).sort((a, b) => a.score - b.score || a.axis - b.axis);
    for (const { axis } of weak) {
      const h = HABITS.find((x) => x.axes.includes(axis) && !why.has(x.code));
      if (h) why.set(h.code, `Votre test : ${HABIT_TOPICS[axis]}`);
      if (why.size >= MAX_HABITS) break;
    }
  }
  return why;
}

const client = requireAuth('client');
const admin = requireAuth('admin');

const CATEGORIES = ['alimentation', 'hydratation', 'habitudes', 'recettes', 'sante'];
const RATE_DAYS = 14; // une livraison se note pendant 14 jours

function cleanTip(b) {
  return {
    title: v.str(b.title, 'titre', { required: true, max: 150 }),
    summary: v.str(b.summary, 'résumé', { max: 300 }),
    body: v.str(b.body, 'texte', { required: true, max: 20000 }),
    category: v.oneOf(b.category, 'catégorie', CATEGORIES) || 'alimentation',
    published: v.bool(b.published),
  };
}

module.exports = (r) => {
  // ---------- Fiches conseils ----------
  r.get('/api/me/tips', client, async () => ({
    tips: await db.many(`SELECT id, title, summary, category, published_at FROM tips WHERE published ORDER BY published_at DESC, id DESC`),
  }));
  r.get('/api/me/tips/:id', client, async (req) => {
    const t = await db.one('SELECT id, title, summary, body, category, published_at FROM tips WHERE id = $1 AND published', [v.id(req.params.id)]);
    if (!t) throw new HttpError(404, 'Fiche introuvable');
    return t;
  });

  r.get('/api/admin/tips', admin, async () => ({ tips: await db.many('SELECT * FROM tips ORDER BY published DESC, coalesce(published_at, updated_at) DESC') }));
  r.post('/api/admin/tips', admin, async (req) => {
    const t = cleanTip(req.body);
    const row = await db.one(`INSERT INTO tips (title, summary, body, category, published, published_at)
      VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 THEN now() END) RETURNING *`, [t.title, t.summary, t.body, t.category, t.published]);
    if (row.published) announce(row);
    return row;
  });
  r.put('/api/admin/tips/:id', admin, async (req) => {
    const t = cleanTip(req.body);
    const before = await db.one('SELECT published_at FROM tips WHERE id = $1', [v.id(req.params.id)]);
    if (!before) throw new HttpError(404, 'Fiche introuvable');
    // La date de publication reste celle de la première publication (pas de nouvelle annonce à chaque correction)
    const row = await db.one(`UPDATE tips SET title = $1, summary = $2, body = $3, category = $4, published = $5,
        published_at = CASE WHEN $5 THEN coalesce(published_at, now()) ELSE published_at END, updated_at = now()
      WHERE id = $6 RETURNING *`, [t.title, t.summary, t.body, t.category, t.published, v.id(req.params.id)]);
    if (row.published && !before.published_at) announce(row);
    return row;
  });
  r.delete('/api/admin/tips/:id', admin, async (req) => {
    const row = await db.one('DELETE FROM tips WHERE id = $1 RETURNING id', [v.id(req.params.id)]);
    if (!row) throw new HttpError(404, 'Fiche introuvable');
    return { ok: true };
  });

  // ---------- Liste d'attente ----------
  r.get('/api/me/waitlist', client, async (req) => ({
    entry: await db.one('SELECT kind, format, note, created_at, notified_at FROM waitlist WHERE client_id = $1', [req.user.id]),
  }));
  r.post('/api/me/waitlist', client, async (req) => {
    const b = req.body;
    const row = await db.one(`INSERT INTO waitlist (client_id, kind, format, note) VALUES ($1, $2, $3, $4)
      ON CONFLICT (client_id) DO UPDATE SET kind = EXCLUDED.kind, format = EXCLUDED.format, note = EXCLUDED.note
      RETURNING kind, format, note, created_at, notified_at`,
    [req.user.id, v.oneOf(b.kind, 'type', ['bilan', 'suivi']) || 'suivi', v.oneOf(b.format, 'format', ['cabinet', 'visio']), v.str(b.note, 'disponibilités', { max: 300 })]);
    pushRole('admin', { title: 'Liste d\'attente', body: `${req.user.first_name} ${req.user.last_name} attend un créneau`, url: '/cockpit/agenda', tag: `attente-${req.user.id}` });
    return { entry: row };
  });
  r.delete('/api/me/waitlist', client, async (req) => {
    await db.query('DELETE FROM waitlist WHERE client_id = $1', [req.user.id]);
    return { entry: null };
  });

  r.get('/api/admin/waitlist', admin, async () => ({
    waitlist: await db.many(`SELECT w.*, u.first_name, u.last_name, u.phone, u.email FROM waitlist w JOIN users u ON u.id = w.client_id
      WHERE u.active ORDER BY w.created_at`),
  }));
  r.delete('/api/admin/waitlist/:clientId', admin, async (req) => {
    await db.query('DELETE FROM waitlist WHERE client_id = $1', [v.id(req.params.clientId, 'client')]);
    return { ok: true };
  });
  // Annick prévient elle-même la liste (ex. après avoir ajouté des horaires)
  r.post('/api/admin/waitlist/notify', admin, async () => ({ notified: await notifyWaitlist() }));

  // ---------- Réussites ----------
  r.get('/api/me/achievements', client, async (req) => achievements.evaluate(req.user.id));

  // La célébration a été montrée : elle ne revient pas
  r.post('/api/me/achievements/seen', client, async (req) => { await achievements.markSeen(req.user.id); return { ok: true }; });

  // Partager une réussite avec Annick : un message du client dans sa conversation (une fois par réussite)
  r.post('/api/me/achievements/:code/share', client, async (req) => {
    const code = v.str(req.params.code, 'réussite', { required: true, max: 40 });
    const badge = achievements.BADGES.find((b) => b.code === code);
    const row = badge && await db.one('SELECT shared_at FROM client_achievements WHERE client_id = $1 AND code = $2', [req.user.id, code]);
    if (!row) throw new HttpError(404, 'Réussite introuvable');
    if (row.shared_at) return { ok: true, already: true };
    const m = await db.one('INSERT INTO messages (client_id, sender_id, body) VALUES ($1, $1, $2) RETURNING *',
      [req.user.id, `J’ai obtenu la réussite « ${badge.name} » dans mon espace Vélona.`]);
    messages.created(m);
    await db.query('UPDATE client_achievements SET shared_at = now(), seen_at = coalesce(seen_at, now()) WHERE client_id = $1 AND code = $2', [req.user.id, code]);
    pushRole('admin', { title: `Réussite de ${req.user.first_name} ${req.user.last_name}`, body: badge.name, url: `/cockpit/clients/${req.user.id}`, tag: `msg-${req.user.id}` });
    return { ok: true };
  });

  // ---------- Habitudes du jour ----------
  r.get('/api/me/habits', client, async (req) => {
    const week = mondayOf(v.date(req.query.week, 'semaine') || todayLocal());
    const today = todayLocal();
    const [rows, logs, why] = await Promise.all([
      db.many('SELECT id, code FROM client_habits WHERE client_id = $1 AND active ORDER BY created_at, id', [req.user.id]),
      db.many(`SELECT l.habit_id, to_char(l.day, 'YYYY-MM-DD') AS day FROM habit_logs l JOIN client_habits h ON h.id = l.habit_id
        WHERE h.client_id = $1 AND l.day BETWEEN $2 AND $3`, [req.user.id, week, addDays(week, 6)]),
      habitSuggestions(req.user.id),
    ]);
    const done = new Set(logs.map((l) => `${l.habit_id}|${l.day}`));
    const habits = rows.filter((h) => HABITS.some((x) => x.code === h.code)).map((h) => {
      const days = Array.from({ length: 7 }, (_, i) => {
        const day = addDays(week, i);
        return { day, done: done.has(`${h.id}|${day}`), future: day > today, editable: day <= today && day >= addDays(today, -6) };
      });
      return { id: h.id, code: h.code, label: HABITS.find((x) => x.code === h.code).label, days, count: days.filter((d) => d.done).length };
    });
    return {
      week_start: week, today, max: MAX_HABITS, habits,
      catalogue: HABITS.map((h) => ({ code: h.code, label: h.label, why: why.get(h.code) || null, chosen: habits.some((x) => x.code === h.code) })),
    };
  });

  r.put('/api/me/habits', client, async (req) => {
    const codes = v.list(req.body.codes, 'habitudes', HABITS.map((h) => h.code), { max: MAX_HABITS });
    await db.tx(async (t) => {
      await t.query('UPDATE client_habits SET active = false WHERE client_id = $1 AND NOT (code = ANY($2::text[]))', [req.user.id, codes]);
      for (const code of codes) {
        await t.query(`INSERT INTO client_habits (client_id, code) VALUES ($1, $2)
          ON CONFLICT (client_id, code) DO UPDATE SET active = true`, [req.user.id, code]);
      }
    });
    return { ok: true, codes };
  });

  // Coche ou décoche une habitude pour un jour (aujourd'hui ou l'un des 6 jours précédents)
  r.post('/api/me/habits/:id/log', client, async (req) => {
    const h = await db.one('SELECT id FROM client_habits WHERE id = $1 AND client_id = $2 AND active', [v.id(req.params.id), req.user.id]);
    if (!h) throw new HttpError(404, 'Habitude introuvable');
    const today = todayLocal();
    const day = v.date(req.body.day, 'jour') || today;
    if (day > today || day < addDays(today, -6)) throw new HttpError(400, 'Vous pouvez cocher aujourd’hui et les 6 jours précédents', { field: 'jour' });
    if (req.body.done === false) await db.query('DELETE FROM habit_logs WHERE habit_id = $1 AND day = $2', [h.id, day]);
    else await db.query('INSERT INTO habit_logs (habit_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING', [h.id, day]);
    return { ok: true, day, done: req.body.done !== false };
  });

  // ---------- Notes des plats livrés ----------
  r.post('/api/me/meals/orders/:id/ratings', client, async (req) => {
    const o = await db.one('SELECT id, status, delivery_date, items FROM meal_orders WHERE id = $1 AND client_id = $2', [v.id(req.params.id), req.user.id]);
    if (!o) throw new HttpError(404, 'Livraison introuvable');
    if (o.status !== 'livre') throw new HttpError(400, 'Vous pourrez noter les plats une fois la livraison reçue');
    if (o.delivery_date < addDays(todayLocal(), -RATE_DAYS)) throw new HttpError(400, `Les plats se notent dans les ${RATE_DAYS} jours suivant la livraison`);
    const delivered = new Set(o.items.map((i) => i.meal_id).filter(Boolean));
    const list = req.body.ratings;
    if (!Array.isArray(list) || !list.length || list.length > 30) throw new HttpError(400, 'Notez au moins un plat');
    const ratings = list.map((x, k) => {
      const mealId = v.id(x && x.meal_id, `plat ${k + 1}`);
      if (!delivered.has(mealId)) throw new HttpError(400, 'Ce plat ne faisait pas partie de la livraison');
      return { mealId, rating: v.int(x.rating, `note ${k + 1}`, { required: true, min: 1, max: 5 }), comment: v.str(x.comment, `avis ${k + 1}`, { max: 500 }) };
    });
    await db.tx(async (t) => {
      for (const x of ratings) {
        await t.query(`INSERT INTO meal_ratings (client_id, order_id, meal_id, rating, comment) VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (order_id, meal_id) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, created_at = now()`,
        [req.user.id, o.id, x.mealId, x.rating, x.comment]);
      }
    });
    return { ratings: await db.many('SELECT meal_id, rating, comment FROM meal_ratings WHERE order_id = $1', [o.id]) };
  });

  // Avis détaillés sur un plat (cockpit)
  r.get('/api/admin/meals/:id/ratings', admin, async (req) => ({
    ratings: await db.many(`SELECT r.rating, r.comment, r.created_at, u.first_name, u.last_name FROM meal_ratings r JOIN users u ON u.id = r.client_id
      WHERE r.meal_id = $1 ORDER BY r.created_at DESC LIMIT 50`, [v.id(req.params.id)]),
  }));
};

// Nouvelle fiche publiée : notification neutre à tous les clients actifs
function announce(tip) {
  pushRole('client', { title: 'Nouvelle fiche conseil', body: tip.title, url: `/app/conseils/${tip.id}`, tag: `conseil-${tip.id}` });
}

module.exports.RATE_DAYS = RATE_DAYS;
module.exports.HABITS = HABITS;
