'use strict';
const fs = require('fs');
const path = require('path');
const { db, v, config, todayLocal, mondayOf, addDays, verifyPassword } = require('../lib/core');
const { HttpError } = require('../lib/http');
const { requireAuth, rateLimit } = require('../lib/auth');
const events = require('../lib/events');
const { getSettings, savePhoto, FORMULAS, itemDate, shopQty } = require('../lib/domain');
const { availableSlots } = require('./public');
const { notify } = require('../lib/mailer');
const { pushRole, isConfigured: pushConfigured } = require('../lib/push');
const messages = require('../lib/messages');
const appointments = require('../lib/appointments');
const documents = require('../lib/documents');
const video = require('../lib/video');
const { slotFreed } = require('../lib/waitlist');
const coaching = require('../lib/coaching');
const achievements = require('../lib/achievements');
const { RATE_DAYS } = require('./engagement');

const client = requireAuth('client');
const MAX_UPCOMING = 2; // rendez-vous à venir réservables en ligne par un même client

// Efface une photo du disque (sans attendre) ; le nom est vérifié pour ne jamais sortir du dossier
function removePhoto(name) {
  if (name && /^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name)) fs.rm(path.join(config.uploadsDir, name), { force: true }, () => {});
}

// Effacement définitif d'un compte client (droit à l'effacement), utilisé par le client lui-même
// et par Annick. Les données de santé et de suivi sont supprimées ; seules les factures restent,
// rattachées au nom du client (obligation comptable). Le compte devient inutilisable.
async function eraseClient(id) {
  const { photos, rooms } = await db.tx(async (t) => {
    const files = await t.many(`SELECT photo FROM checkins WHERE client_id = $1 AND photo IS NOT NULL
      UNION SELECT photo FROM messages WHERE client_id = $1 AND photo IS NOT NULL
      UNION SELECT photo FROM meal_logs WHERE client_id = $1 AND photo IS NOT NULL`, [id]);
    const videoRooms = await t.many(`SELECT video_room FROM appointments WHERE client_id = $1 AND video_room IS NOT NULL`, [id]);
    for (const table of ['checkins', 'meal_logs', 'meal_ratings', 'waitlist', 'client_habits', 'client_achievements', 'consultations', 'programs', 'menu_plans', 'meal_subscriptions', 'meal_orders', 'messages', 'appointments']) {
      await t.query(`DELETE FROM ${table} WHERE client_id = $1`, [id]);
    }
    for (const table of ['vitality_tests', 'push_subscriptions', 'oauth_identities', 'password_resets', 'sessions', 'client_profiles']) {
      await t.query(`DELETE FROM ${table} WHERE user_id = $1`, [id]);
    }
    // Compte rendu inutilisable : plus d'e-mail, de téléphone ni de mot de passe valable.
    // Le nom reste, pour les factures conservées.
    await t.query(`UPDATE users SET email = $2, phone = NULL, password_hash = 'supprime', active = false, must_change_password = false WHERE id = $1`,
      [id, `supprime-${id}@${ERASED_DOMAIN}`]);
    return { photos: files.map((f) => f.photo), rooms: videoRooms.map((r0) => r0.video_room) };
  });
  for (const name of photos) removePhoto(name);
  for (const room of rooms) video.deleteRoom(room);
  events.disconnectUser(id);
}
const ERASED_DOMAIN = 'compte-supprime.invalid';

// Factures encore dues : on les règle ou on les annule avant d'effacer un compte
async function unpaidInvoices(id) {
  return (await db.one(`SELECT count(*)::int AS n FROM invoices WHERE client_id = $1 AND status IN ('en_attente', 'declaree')`, [id])).n;
}

const SKIP_NOTICE_DAYS = 2; // une livraison se saute jusqu'à l'avant-veille

// Ce que le client peut faire sur une livraison
function skipPolicy(order) {
  const deadline = addDays(order.delivery_date, -SKIP_NOTICE_DAYS); // dernier jour pour changer d'avis
  const open = todayLocal() <= deadline;
  return { skip_deadline: deadline, can_skip: open && order.status === 'a_preparer', can_restore: open && order.status === 'saute' };
}

async function skipOrder(req, skip) {
  const o = await db.one('SELECT id, client_id, delivery_date, status FROM meal_orders WHERE id = $1 AND client_id = $2', [v.id(req.params.id), req.user.id]);
  if (!o) throw new HttpError(404, 'Livraison introuvable');
  const p = skipPolicy(o);
  if (skip ? !p.can_skip : !p.can_restore) {
    throw new HttpError(400, todayLocal() > p.skip_deadline
      ? `Cette livraison se modifiait jusqu'au ${p.skip_deadline.split('-').reverse().join('/')}. Écrivez à Annick.`
      : 'Cette livraison ne peut plus être modifiée.');
  }
  const row = await db.one(`UPDATE meal_orders SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING id, delivery_date, status, items`,
    [o.id, skip ? 'saute' : 'a_preparer', skip ? 'a_preparer' : 'saute']);
  if (!row) throw new HttpError(409, 'Cette livraison vient d\'être modifiée. Rechargez la page.');
  const who = `${req.user.first_name} ${req.user.last_name}`.trim();
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${o.delivery_date}T12:00:00Z`));
  const message = { title: skip ? 'Livraison sautée' : 'Livraison rétablie', body: `${who} · ${day}`, url: '/cuisine', tag: `livraison-${o.id}` };
  pushRole('kitchen', message);
  pushRole('admin', { ...message, url: `/cockpit/clients/${req.user.id}` });
  return { ...row, ...skipPolicy(row) };
}

// E-mail à toute l'équipe d'administration (sans attendre l'envoi)
async function notifyAdmins(subject, text) {
  const admins = await db.many(`SELECT email FROM users WHERE role = 'admin' AND active`);
  for (const a of admins) notify(a.email, subject, text);
}

const PROFILE_TEXT = ['sex', 'nationality', 'quartier', 'address', 'occupation', 'activity_level', 'follow_channel', 'family_status',
  'who_cooks', 'food_budget', 'reason', 'condition_other', 'medication', 'allergies', 'forbidden_foods', 'forbidden_reason',
  'expectations', 'goals', 'meal_interest', 'source'];
const CONDITIONS = ['diabete', 'hypertension', 'surpoids', 'digestif', 'grossesse', 'cholesterol', 'anemie', 'autre'];
const HABIT_KEYS = ['staples', 'drinks', 'alcohol', 'tobacco', 'sleep', 'stress', 'sport', 'sport_detail',
  'breakfast', 'breakfast_time', 'snack_am', 'snack_am_time', 'lunch', 'lunch_time', 'snack_pm', 'snack_pm_time', 'dinner', 'dinner_time'];

// Nettoie la partie « patient » de la fiche de renseignements (partagée avec le cockpit)
function cleanProfile(b) {
  const out = {};
  for (const k of PROFILE_TEXT) if (b[k] !== undefined) out[k] = v.str(b[k], k, { max: k === 'address' ? 300 : 1000 });
  if (b.birth_date !== undefined) out.birth_date = v.date(b.birth_date, 'date de naissance');
  if (b.household_size !== undefined) out.household_size = v.int(b.household_size, 'personnes au foyer', { min: 1, max: 30 });
  if (b.conditions !== undefined) out.conditions = v.list(b.conditions, 'antécédents', CONDITIONS);
  if (b.habits !== undefined) {
    if (typeof b.habits !== 'object' || b.habits === null || Array.isArray(b.habits)) throw new HttpError(400, 'Habitudes invalides');
    out.habits = {};
    for (const k of HABIT_KEYS) if (b.habits[k] !== undefined) out.habits[k] = v.str(b.habits[k], k, { max: 500 });
  }
  return out;
}
async function updateProfile(userId, data) {
  const keys = Object.keys(data);
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  await db.query(`INSERT INTO client_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [userId]);
  await db.query(`UPDATE client_profiles SET ${sets}, updated_at = now() WHERE user_id = $1`, [userId, ...keys.map((k) => data[k])]);
}

async function activeProgram(clientId) {
  return db.one(`SELECT * FROM programs WHERE client_id = $1 AND status = 'actif' ORDER BY start_date DESC LIMIT 1`, [clientId]);
}

// Progression vers l'objectif (en %), à partir du dernier relevé
function progress(program, checkins) {
  if (!program || program.start_value === null || program.target_value === null) return null;
  const key = program.metric;
  const last = checkins.find((c) => c[key] !== null && c[key] !== undefined);
  const current = last ? parseFloat(last[key]) : parseFloat(program.start_value);
  const start = parseFloat(program.start_value);
  const target = parseFloat(program.target_value);
  if (start === target) return { current, pct: 100 };
  const pct = Math.max(0, Math.min(100, Math.round(((start - current) / (start - target)) * 100)));
  return { current, change: Math.round((current - start) * 10) / 10, pct };
}

// Rayons de la liste de courses, reconnus par mots-clés dans le nom de l'ingrédient
const AISLES = [
  ['Fruits et légumes', ['brède', 'tomate', 'carotte', 'oignon', 'ail', 'gingembre', 'banane', 'papaye', 'mangue', 'citron', 'légume', 'chou', 'courgette', 'poivron',
    'salade', 'concombre', 'orange', 'pomme', 'ananas', 'fruit', 'persil', 'coriandre', 'épinard', 'avocat', 'aubergine', 'haricot vert', 'potiron', 'letchi', 'goyave', 'ciboule']],
  ['Viandes, poissons et œufs', ['poulet', 'bœuf', 'boeuf', 'porc', 'poisson', 'œuf', 'oeuf', 'viande', 'thon', 'crevette', 'zébu', 'zebu', 'dinde', 'sardine', 'tilapia']],
  ['Féculents et légumineuses', ['riz', 'manioc', 'patate', 'pâte', 'pain', 'maïs', 'mais', 'lentille', 'haricot', 'pois', 'tsaramaso', 'voanjobory', 'semoule', 'farine', 'avoine', 'pomme de terre', 'igname', 'taro']],
  ['Crèmerie', ['lait', 'yaourt', 'fromage', 'beurre', 'crème']],
  ['Épicerie', ['lait de coco', 'huile', 'sel', 'sucre', 'épice', 'curry', 'vinaigre', 'sauce', 'concentré', 'bouillon', 'miel', 'arachide', 'cacahuète']],
];
function aisle(name) {
  const n = name.toLowerCase();
  // « haricot vert » (légume) avant « haricot » (légumineuse) : on cherche le mot-clé le plus long
  let best = null; let len = 0;
  for (const [group, words] of AISLES) for (const w of words) if (n.includes(w) && w.length > len) { best = group; len = w.length; }
  return best || 'Épicerie';
}

// Semaines d'un programme, comme sur la page Programmes : 30 j = 4 check-ins, 60 j = 8, 90 j = 12
const programWeeks = (kind) => Math.floor(parseInt(kind, 10) / 7);

// Jalons de la frise : seulement ce que chaque programme promet (page Programmes du site)
const MILESTONES = {
  30: { mi: 'Mi-parcours', fin: 'Fin du programme' },
  60: { mi: 'Bilan de mi-parcours', fin: 'Fin du programme' },
  90: { mi: 'Mi-parcours', fin: 'Bilan final et plan de maintien' },
};

// Repas livrés par Vélona et repas déjà notés dans le journal, pour une semaine (« jour|créneau », jour 0 = lundi)
async function weekMarks(clientId, week) {
  const [orders, logs] = await Promise.all([
    // Une livraison peut couvrir le début de la semaine suivante : on part de la semaine précédente
    db.many(`SELECT delivery_date, items FROM meal_orders WHERE client_id = $1 AND delivery_date BETWEEN $2 AND $3 AND status NOT IN ('saute', 'incident')`, [clientId, addDays(week, -6), addDays(week, 6)]),
    db.many(`SELECT DISTINCT eaten_on - $2::date AS day, slot FROM meal_logs WHERE client_id = $1 AND eaten_on BETWEEN $2 AND $3`, [clientId, week, addDays(week, 6)]),
  ]);
  return {
    delivered: [...new Set(orders.flatMap((o) => o.items.filter((i) => mondayOf(itemDate(o, i)) === week).map((i) => `${i.day}|${i.slot}`)))],
    logged: logs.map((l) => `${l.day}|${l.slot}`),
  };
}

async function menuWithMeals(clientId, weekStart) {
  const plan = await db.one('SELECT * FROM menu_plans WHERE client_id = $1 AND week_start = $2', [clientId, weekStart]);
  if (!plan) return { week_start: weekStart, items: [], note: null };
  const ids = [...new Set(plan.items.map((i) => i.meal_id).filter(Boolean))];
  const meals = ids.length ? await db.many('SELECT id, name, description, meal_type, tags, photo FROM meals WHERE id = ANY($1::int[])', [ids]) : [];
  const byId = new Map(meals.map((m) => [m.id, m]));
  return { week_start: weekStart, note: plan.note, items: plan.items.map((i) => ({ ...i, meal: byId.get(i.meal_id) || null })) };
}

module.exports = (r) => {
  r.get('/api/me/dashboard', client, async (req) => {
    const id = req.user.id;
    const [program, checkins, nextAppt, sub, unread, pending, profile, started] = await Promise.all([
      activeProgram(id),
      db.many('SELECT id, created_at, weight, waist, energy, sleep, glucose FROM checkins WHERE client_id = $1 ORDER BY created_at DESC LIMIT 12', [id]),
      db.one(`SELECT * FROM appointments WHERE client_id = $1 AND status = 'confirme' AND starts_at > now() ORDER BY starts_at LIMIT 1`, [id]),
      db.one('SELECT * FROM meal_subscriptions WHERE client_id = $1', [id]),
      db.one('SELECT count(*)::int AS n FROM messages WHERE client_id = $1 AND sender_id IS DISTINCT FROM $1 AND read_at IS NULL', [id]),
      db.one(`SELECT count(*)::int AS n, coalesce(sum(amount_mga), 0)::int AS total FROM invoices WHERE client_id = $1 AND status = 'en_attente'`, [id]),
      db.one('SELECT checkin_fields, conditions, birth_date, activity_level, reason, goals FROM client_profiles WHERE user_id = $1', [id]),
      // Parcours de démarrage : ce que le client a déjà fait
      // Bilan réservé en ligne, ou déjà fait (fiche de consultation remplie par Annick, même sans rendez-vous en ligne)
      db.one(`SELECT (EXISTS (SELECT 1 FROM appointments WHERE client_id = $1 AND status IN ('confirme', 'termine'))
          OR EXISTS (SELECT 1 FROM consultations WHERE client_id = $1)) AS booked,
        EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = $1) AS push,
        EXISTS (SELECT 1 FROM meal_logs WHERE client_id = $1) AS journal`, [id]),
    ]);
    const last = checkins[0];
    const daysSince = last ? Math.floor((Date.now() - new Date(last.created_at).getTime()) / 86400000) : null;
    const nextDelivery = sub && sub.status === 'actif'
      ? await db.one(`SELECT delivery_date, status, jsonb_array_length(items)::int AS count FROM meal_orders WHERE client_id = $1 AND delivery_date >= $2 AND status <> 'saute' ORDER BY delivery_date LIMIT 1`, [id, todayLocal()])
      : null;
    const checkinDue = daysSince === null || daysSince >= 6;
    // Accompagnement : série, mot d'Annick, repas du jour, tâches, indicateurs, recommandations
    const allDates = (await db.many('SELECT created_at FROM checkins WHERE client_id = $1 ORDER BY created_at DESC LIMIT 400', [id])).map((c) => coaching.localDate(c.created_at));
    const [annick, today, todo, recos, kpis, ach] = await Promise.all([
      coaching.annickWord(id),
      coaching.todayMeals(id),
      coaching.weekTodo(id, { checkinDue, daysSince, skipPolicy, unread: unread.n }),
      coaching.recommendations(id, { checkins, nextAppt }),
      coaching.indicators(id, { checkins }),
      achievements.evaluate(id),
    ]);
    // Réussites : la célébration du moment, les 3 dernières, la plus proche à obtenir
    const earnedList = ach.badges.filter((b) => b.earned).sort((a, b) => new Date(b.unlocked_at) - new Date(a.unlocked_at));
    const nextBadge = ach.badges.filter((b) => !b.earned && b.pct > 0).sort((a, b) => b.pct - a.pct)[0] || null;
    const achSummary = { celebrate: ach.celebrate, facts: ach.facts, unseen_count: ach.unseen_count, recent: earnedList.slice(0, 3), next: nextBadge,
      earned_count: earnedList.length, total: ach.badges.length, stage: ach.stages.find((s) => s.state === 'now') || null };
    const programWeek = program
      ? { current: Math.min(Math.floor((Date.parse(todayLocal()) - Date.parse(program.start_date)) / (7 * 86400000)) + 1, programWeeks(program.kind)), total: programWeeks(program.kind) }
      : null;
    return {
      program, progress: progress(program, checkins), checkins: checkins.reverse(), next_appointment: nextAppt, subscription: sub,
      next_delivery: nextDelivery, unread_messages: unread.n, pending_invoices: pending,
      checkin_due: checkinDue, days_since_checkin: daysSince,
      coaching: { streak: coaching.weekStreak(allDates), annick, today, todo, recos, kpis, program_week: programWeek, achievements: achSummary },
      checkin_fields: profile ? profile.checkin_fields : ['weight', 'waist', 'energy', 'sleep'],
      // Étapes du parcours de démarrage (affiché sur l'accueil tant qu'il n'est pas terminé)
      onboarding: {
        profile: !!(profile && profile.birth_date && profile.activity_level && (profile.reason || profile.goals)),
        booked: started.booked,
        checkin: checkins.length > 0,
        push: pushConfigured() ? started.push : null, // null : notifications non configurées sur ce serveur, étape masquée
        journal: started.journal,
      },
    };
  });

  r.get('/api/me/profile', client, async (req) => {
    const p = await db.one('SELECT * FROM client_profiles WHERE user_id = $1', [req.user.id]);
    return { user: req.user, profile: p };
  });

  r.put('/api/me/profile', client, async (req) => {
    const b = req.body;
    if (b.phone !== undefined) await db.query('UPDATE users SET phone = $1 WHERE id = $2', [v.str(b.phone, 'téléphone', { required: true, max: 30 }), req.user.id]);
    await updateProfile(req.user.id, cleanProfile(b));
    return { ok: true };
  });

  // ---------- Programme ----------
  // Programme en cours (ou le dernier terminé), frise et jalons, objectif, prochain rendez-vous,
  // étape du parcours, recommandations et synthèse du dernier bilan.
  // De la fiche de consultation, seuls la conclusion, le programme et les repas proposés sont montrés :
  // les mesures, le bilan biologique, l'évaluation et les notes internes d'Annick restent privés.
  r.get('/api/me/program', client, async (req) => {
    const id = req.user.id;
    const today = todayLocal();
    const [current, history, checkins, nextAppt, ach, synthesis] = await Promise.all([
      db.one(`SELECT * FROM programs WHERE client_id = $1 AND status IN ('actif', 'pause') ORDER BY (status = 'actif') DESC, start_date DESC LIMIT 1`, [id]),
      db.many(`SELECT id, kind, start_date, end_date, goal_label, metric, start_value, target_value, status FROM programs
        WHERE client_id = $1 AND status IN ('termine', 'annule') ORDER BY start_date DESC LIMIT 10`, [id]),
      db.many('SELECT id, created_at, weight, waist, energy, sleep, glucose FROM checkins WHERE client_id = $1 ORDER BY created_at DESC LIMIT 12', [id]),
      db.one(`SELECT id, starts_at, format, kind FROM appointments WHERE client_id = $1 AND status = 'confirme' AND starts_at > now() ORDER BY starts_at LIMIT 1`, [id]),
      achievements.evaluate(id),
      // « Non » (pas de repas livrés proposés) n'est pas affiché comme un conseil
      db.one(`SELECT to_char(consulted_at, 'YYYY-MM-DD') AS consulted_at, conclusion, program_prescribed, NULLIF(meals_prescribed, 'Non') AS meals_prescribed FROM consultations
        WHERE client_id = $1 AND (coalesce(conclusion, '') <> '' OR coalesce(program_prescribed, '') <> '' OR coalesce(NULLIF(meals_prescribed, 'Non'), '') <> '')
        ORDER BY consulted_at DESC, id DESC LIMIT 1`, [id]),
    ]);
    const stage = ach.stages.find((s) => s.state === 'now') || null;
    if (!current) return { program: null, history, next_appointment: nextAppt, stage, stages: ach.stages, synthesis };
    const totalDays = parseInt(current.kind, 10);
    const elapsed = Math.max(0, Math.min(totalDays, Math.round((Date.parse(today) - Date.parse(current.start_date)) / 86400000)));
    const half = addDays(current.start_date, Math.ceil(totalDays / 2));
    const recos = await coaching.recommendations(id, { checkins, nextAppt });
    return {
      program: current, history, next_appointment: nextAppt, stage, stages: ach.stages, recos, synthesis,
      progress: progress(current, checkins),
      timeline: {
        today, total_days: totalDays, elapsed_days: elapsed, pct: Math.round((elapsed / totalDays) * 100),
        week: Math.min(Math.floor(elapsed / 7) + 1, programWeeks(current.kind)), weeks: programWeeks(current.kind),
        milestones: [
          { key: 'debut', title: 'Début du programme', date: current.start_date, done: true },
          { key: 'mi', title: MILESTONES[current.kind].mi, date: half, done: today >= half },
          { key: 'fin', title: MILESTONES[current.kind].fin, date: current.end_date, done: today >= current.end_date },
        ],
      },
    };
  });

  // ---------- Check-ins ----------
  r.get('/api/me/checkins', client, async (req) => {
    const [checkins, program] = await Promise.all([
      db.many('SELECT * FROM checkins WHERE client_id = $1 ORDER BY created_at DESC LIMIT 200', [req.user.id]),
      activeProgram(req.user.id),
    ]);
    // Dates locales (fuseau de Madagascar) : la frise de régularité compte les semaines du lundi au dimanche
    const dates = checkins.map((c) => coaching.localDate(c.created_at));
    return { checkins: checkins.map((c, i) => ({ ...c, local_date: dates[i] })), program, streak: coaching.weekStreak(dates), today: todayLocal() };
  });

  r.post('/api/me/checkins', client, async (req) => {
    const b = req.body;
    const recent = await db.one(`SELECT count(*)::int AS n FROM checkins WHERE client_id = $1 AND created_at > now() - interval '1 day'`, [req.user.id]);
    if (recent.n >= 3) throw new HttpError(429, 'Vous avez déjà envoyé plusieurs check-ins aujourd\'hui');
    const data = {
      weight: v.num(b.weight, 'poids', { min: 20, max: 350 }),
      waist: v.num(b.waist, 'tour de taille', { min: 30, max: 250 }),
      energy: v.int(b.energy, 'énergie', { min: 1, max: 5 }),
      sleep: v.oneOf(b.sleep, 'sommeil', ['faible', 'moyen', 'bon']),
      glucose: v.num(b.glucose, 'glycémie', { min: 0.2, max: 6 }),
      bp: v.str(b.bp, 'tension', { max: 20 }),
      note: v.str(b.note, 'commentaire', { max: 1000 }),
    };
    if (Object.values(data).every((x) => x === null) && !b.photo) throw new HttpError(400, 'Renseignez au moins une valeur');
    const photo = savePhoto(b.photo);
    return db.one(`INSERT INTO checkins (client_id, weight, waist, energy, sleep, glucose, bp, note, photo)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [req.user.id, data.weight, data.waist, data.energy, data.sleep, data.glucose, data.bp, data.note, photo]);
  });

  // ---------- Journal des repas ----------
  // Le client note (photo et/ou mot) ce qu'il mange ; Annick consulte et commente.
  r.get('/api/me/meal-logs', client, async (req) => {
    const to = v.date(req.query.to, 'au') || todayLocal();
    const from = v.date(req.query.from, 'du') || addDays(to, -13);
    return {
      from, to,
      logs: await db.many(`SELECT id, eaten_on, slot, photo, note, created_at, comment, commented_at FROM meal_logs
        WHERE client_id = $1 AND eaten_on BETWEEN $2 AND $3 ORDER BY eaten_on DESC, created_at DESC LIMIT 200`, [req.user.id, from, to]),
    };
  });

  r.post('/api/me/meal-logs', client, async (req) => {
    const b = req.body;
    rateLimit('meal-log:' + req.user.id, 20, 24 * 3600000);
    const today = todayLocal();
    const eatenOn = v.date(b.eaten_on, 'jour') || today;
    if (eatenOn > today || eatenOn < addDays(today, -6)) throw new HttpError(400, 'Choisissez un jour de la semaine écoulée', { field: 'jour' });
    const slot = v.oneOf(b.slot, 'repas', ['petit-dejeuner', 'dejeuner', 'diner', 'collation'], { required: true });
    const note = v.str(b.note, 'description', { max: 1000 });
    if (!note && !b.photo) throw new HttpError(400, 'Ajoutez une photo ou décrivez votre repas', { field: 'description' });
    const photo = savePhoto(b.photo);
    return db.one(`INSERT INTO meal_logs (client_id, eaten_on, slot, photo, note) VALUES ($1, $2, $3, $4, $5)
      RETURNING id, eaten_on, slot, photo, note, created_at, comment, commented_at`, [req.user.id, eatenOn, slot, photo, note]);
  });

  r.delete('/api/me/meal-logs/:id', client, async (req) => {
    const row = await db.one('DELETE FROM meal_logs WHERE id = $1 AND client_id = $2 RETURNING photo', [v.id(req.params.id), req.user.id]);
    if (!row) throw new HttpError(404, 'Repas introuvable');
    removePhoto(row.photo);
    return { ok: true };
  });

  // ---------- Menus ----------
  r.get('/api/me/menu', client, async (req) => {
    const week = mondayOf(v.date(req.query.week, 'semaine') || todayLocal());
    const [menu, marks] = await Promise.all([menuWithMeals(req.user.id, week), weekMarks(req.user.id, week)]);
    return { ...menu, ...marks, today: todayLocal() };
  });

  // Liste de courses de la semaine : ingrédients (par portion) des repas du menu que le client
  // prépare lui-même. Les repas livrés par Vélona sont exclus. Classement par rayon automatique.
  r.get('/api/me/shopping', client, async (req) => {
    const week = mondayOf(v.date(req.query.week, 'semaine') || todayLocal());
    const [plan, marks] = await Promise.all([
      db.one('SELECT items FROM menu_plans WHERE client_id = $1 AND week_start = $2', [req.user.id, week]),
      weekMarks(req.user.id, week),
    ]);
    if (!plan) return { week_start: week, has_menu: false, groups: [], meals: [], delivered_count: 0 };
    const delivered = new Set(marks.delivered);
    const toCook = plan.items.filter((i) => i.meal_id && !delivered.has(`${i.day}|${i.slot}`));
    const ids = [...new Set(toCook.map((i) => i.meal_id))];
    const meals = ids.length ? await db.many('SELECT id, name, ingredients FROM meals WHERE id = ANY($1::int[])', [ids]) : [];
    const byId = new Map(meals.map((m) => [m.id, m]));
    const totals = new Map();
    for (const it of toCook) {
      const meal = byId.get(it.meal_id);
      if (!meal) continue;
      for (const ing of meal.ingredients || []) {
        const name = String(ing.name || '').trim();
        if (!name) continue;
        const unit = String(ing.unit || '').trim();
        const key = `${name.toLowerCase()}|${unit}`;
        const cur = totals.get(key) || { name, unit, qty: 0 };
        cur.qty += Number(ing.qty) || 0;
        totals.set(key, cur);
      }
    }
    const groups = new Map();
    for (const item of [...totals.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
      const g = aisle(item.name);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ ...item, qty: shopQty(item.qty, item.unit) });
    }
    const order = AISLES.map((a) => a[0]);
    return {
      week_start: week, has_menu: true,
      delivered_count: plan.items.filter((i) => delivered.has(`${i.day}|${i.slot}`)).length,
      meals: toCook.map((i) => ({ day: i.day, slot: i.slot, name: byId.get(i.meal_id) ? byId.get(i.meal_id).name : 'Plat' })),
      groups: order.filter((g) => groups.has(g)).map((g) => ({ name: g, items: groups.get(g) })),
    };
  });

  // Menus de la semaine en PDF (A4 paysage, à imprimer ou partager)
  r.get('/api/me/menu/pdf', client, async (req, res) => {
    const week = mondayOf(v.date(req.query.week, 'semaine') || todayLocal());
    const menu = await menuWithMeals(req.user.id, week);
    if (!menu.items.length) throw new HttpError(404, 'Pas de menu pour cette semaine');
    documents.sendPdf(res, documents.menuPdf(menu, req.user, await getSettings()), `menus-velona-${week}.pdf`);
  });

  // ---------- Repas livrés ----------
  r.get('/api/me/meals', client, async (req) => {
    const [sub, rows, settings] = await Promise.all([
      db.one('SELECT * FROM meal_subscriptions WHERE client_id = $1', [req.user.id]),
      db.many(`SELECT id, delivery_date, status, items FROM meal_orders WHERE client_id = $1 AND delivery_date >= $2::date - 14 ORDER BY delivery_date`, [req.user.id, todayLocal()]),
      getSettings(),
    ]);
    const rated = await db.many('SELECT order_id, meal_id, rating, comment FROM meal_ratings WHERE client_id = $1 AND order_id = ANY($2::int[])', [req.user.id, rows.map((o) => o.id)]);
    const rateFrom = addDays(todayLocal(), -RATE_DAYS);
    const orders = rows.map((o) => ({ ...o, ...skipPolicy(o), can_rate: o.status === 'livre' && o.delivery_date >= rateFrom,
      ratings: rated.filter((x) => x.order_id === o.id).map(({ meal_id, rating, comment }) => ({ meal_id, rating, comment })) }));
    return { subscription: sub, orders, formulas: FORMULAS, prices: settings.prices, delivery: settings.delivery };
  });

  r.put('/api/me/meals', client, async (req) => {
    const b = req.body;
    const s = await getSettings();
    const formula = v.oneOf(b.formula, 'formule', Object.keys(FORMULAS), { required: true });
    const days = v.list(b.delivery_days, 'jours de livraison', s.delivery.days.length ? s.delivery.days : ['lundi', 'jeudi']);
    if (!days.length) throw new HttpError(400, 'Choisissez au moins un jour de livraison', { field: 'jours de livraison' });
    const address = v.str(b.address, 'adresse', { required: true, max: 300 });
    const quartier = v.str(b.quartier, 'quartier', { required: true, max: 100 });
    const instructions = v.str(b.instructions, 'instructions', { max: 500 });
    const asked = v.oneOf(b.status, 'statut', ['actif', 'pause', 'arrete']) || 'actif';
    // Le client demande, Annick valide : une nouvelle formule (ou un changement de formule, ou une
    // reprise après arrêt) passe par « demande » et ne génère aucune commande avant sa validation.
    // Mettre en pause puis reprendre la même formule déjà validée reste libre.
    const prev = await db.one('SELECT formula, status FROM meal_subscriptions WHERE client_id = $1', [req.user.id]);
    const validated = prev && ['actif', 'pause'].includes(prev.status) && prev.formula === formula;
    if (asked === 'pause' && !validated) throw new HttpError(400, 'Seule une formule validée par Annick peut être mise en pause', { field: 'statut' });
    const status = asked === 'actif' && !validated ? 'demande' : asked;
    // Point GPS exact (facultatif) : latitude et longitude vont ensemble
    const lat = v.num(b.delivery_lat, 'latitude', { min: -90, max: 90 });
    const lng = v.num(b.delivery_lng, 'longitude', { min: -180, max: 180 });
    if ((lat === null) !== (lng === null)) throw new HttpError(400, 'Indiquez la latitude et la longitude du point de livraison', { field: 'coordonnées GPS' });
    const row = await db.one(`INSERT INTO meal_subscriptions (client_id, formula, delivery_days, address, quartier, instructions, status, delivery_lat, delivery_lng)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (client_id) DO UPDATE SET formula = $2, delivery_days = $3, address = $4, quartier = $5, instructions = $6, status = $7,
        delivery_lat = $8, delivery_lng = $9, updated_at = now()
      RETURNING *`, [req.user.id, formula, days, address, quartier, instructions, status, lat, lng]);
    // Les livraisons pas encore effectuées partent à la nouvelle adresse
    await db.query(`UPDATE meal_orders SET address = $2, quartier = $3, instructions = $4, delivery_lat = $5, delivery_lng = $6, updated_at = now()
      WHERE client_id = $1 AND delivery_date >= $7 AND status IN ('a_preparer', 'pret', 'en_livraison')`,
      [req.user.id, address, quartier, instructions, lat, lng, todayLocal()]);
    // Annick est prévenue de toute nouvelle demande et de tout changement de statut
    const who = `${req.user.first_name} ${req.user.last_name}`.trim();
    const label = FORMULAS[formula].label;
    if (status === 'demande' && !(prev && prev.status === 'demande' && prev.formula === formula)) {
      pushRole('admin', { title: 'Formule repas à valider', body: `${who} · ${label}`, url: `/cockpit/clients/${req.user.id}`, tag: `repas-${req.user.id}` });
      await notifyAdmins('Formule repas à valider', `${who} demande la formule ${label} (livraison le ${days.join(' et ')}, ${quartier}).\nValidez-la dans son dossier, onglet Repas, puis établissez la facture.`);
    } else if (prev && prev.status !== status) {
      const what = { actif: 'a repris ses livraisons', pause: 'a mis ses livraisons en pause', arrete: 'a arrêté sa formule repas' }[status];
      pushRole('admin', { title: 'Formule repas', body: `${who} ${what}`, url: `/cockpit/clients/${req.user.id}`, tag: `repas-${req.user.id}` });
    }
    return row;
  });

  // Sauter une livraison (absence, voyage…) sans mettre toute la formule en pause, ou la rétablir.
  // Possible jusqu'à SKIP_NOTICE_DAYS jours avant : la cuisine a besoin de ce délai pour ses achats.
  r.post('/api/me/meals/orders/:id/skip', client, async (req) => skipOrder(req, true));
  r.post('/api/me/meals/orders/:id/restore', client, async (req) => skipOrder(req, false));

  // ---------- Rendez-vous ----------
  r.get('/api/me/appointments', client, async (req) => {
    const { agenda } = await getSettings();
    const rows = await db.many(`SELECT id, client_id, starts_at, duration_min, format, kind, status, client_note, created_at, reschedule_count, rescheduled_from
      FROM appointments WHERE client_id = $1 ORDER BY starts_at DESC LIMIT 50`, [req.user.id]);
    return {
      appointments: rows.map((a) => ({ ...a, ...appointments.policy(a, agenda) })),
      slots: await availableSlots(),
      rules: { change_notice_hours: agenda.change_notice_hours ?? 12, max_reschedules: agenda.max_reschedules ?? 2, max_upcoming: MAX_UPCOMING },
    };
  });

  r.post('/api/me/appointments', client, async (req) => {
    const b = req.body;
    const startsAt = v.instant(b.starts_at, 'créneau', { required: true });
    // Un client ne peut pas bloquer l'agenda : nombre limité de rendez-vous à venir
    const upcoming = await db.one(`SELECT count(*)::int AS n FROM appointments WHERE client_id = $1 AND status = 'confirme' AND starts_at > now()`, [req.user.id]);
    if (upcoming.n >= MAX_UPCOMING) {
      throw new HttpError(400, `Vous avez déjà ${upcoming.n} rendez-vous à venir. Déplacez-en un, ou écrivez à Annick pour en ajouter.`);
    }
    const slots = await availableSlots();
    const slot = slots.find((s) => s.starts_at === startsAt);
    if (!slot) throw new HttpError(409, 'Ce créneau n\'est plus disponible. Choisissez-en un autre.');
    const format = v.oneOf(b.format, 'format', ['cabinet', 'visio'], { required: true });
    const kind = v.oneOf(b.kind, 'type', ['bilan', 'suivi']) || 'bilan';
    const s = await getSettings();
    let appt;
    try {
      appt = await db.one(`INSERT INTO appointments (client_id, starts_at, duration_min, format, kind, client_note) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [req.user.id, slot.starts_at, s.agenda.slot_minutes || 60, format, kind, v.str(b.note, 'note', { max: 1000 })]);
    } catch (e) {
      if (e.code === '23505') throw new HttpError(409, 'Ce créneau vient d\'être réservé. Choisissez-en un autre.');
      throw e;
    }
    await db.query('DELETE FROM waitlist WHERE client_id = $1', [req.user.id]); // créneau trouvé : plus besoin d'attendre
    const when = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Indian/Antananarivo', dateStyle: 'full', timeStyle: 'short' }).format(new Date(appt.starts_at));
    notify(req.user.email, 'Votre rendez-vous Vélona est confirmé', `Bonjour ${req.user.first_name},\n\nVotre ${kind === 'bilan' ? 'bilan nutritionnel' : 'consultation de suivi'} est confirmé le ${when} (${format === 'visio' ? 'en visio' : 'au cabinet'}).\n${format === 'cabinet' && s.cabinet.address ? 'Adresse : ' + s.cabinet.address + '\n' : ''}${format === 'visio' ? `Le jour J, rejoignez la visio depuis votre espace (ouverte ${video.OPEN_BEFORE_MIN} min avant) : ${video.joinLink(appt.id)}\n` : ''}\nÀ bientôt,\nAnnick`);
    pushRole('admin', { title: 'Nouveau rendez-vous', body: `${req.user.first_name} ${req.user.last_name} · ${when}`, url: '/cockpit/agenda', tag: `rdv-${appt.id}` });
    await notifyAdmins('Nouveau rendez-vous', `${req.user.first_name} ${req.user.last_name} a réservé un ${kind} le ${when} (${format}).`);
    return appt;
  });

  r.post('/api/me/appointments/:id/cancel', client, async (req) => {
    const a = await db.one('SELECT * FROM appointments WHERE id = $1 AND client_id = $2', [v.id(req.params.id), req.user.id]);
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable');
    if (a.status !== 'confirme') throw new HttpError(400, 'Ce rendez-vous ne peut plus être annulé');
    const { agenda } = await getSettings();
    if (!appointments.policy(a, agenda).can_cancel) throw new HttpError(400, `Annulation possible jusqu'à ${agenda.change_notice_hours ?? 12} h avant. Écrivez à Annick via la messagerie.`);
    await db.query(`UPDATE appointments SET status = 'annule' WHERE id = $1`, [a.id]);
    video.deleteRoom(a.video_room);
    slotFreed(a.starts_at); // prévient la liste d'attente
    // Annick est prévenue : le créneau redevient libre dans son agenda
    const when = appointments.fmtWhen(a.starts_at);
    const who = `${req.user.first_name} ${req.user.last_name}`.trim();
    pushRole('admin', { title: 'Rendez-vous annulé', body: `${who} · ${when}`, url: '/cockpit/agenda', tag: `rdv-${a.id}` });
    await notifyAdmins('Rendez-vous annulé', `${who} a annulé son rendez-vous du ${when} (${a.format}). Le créneau est de nouveau disponible.`);
    return { ok: true };
  });

  // Report par le client : un créneau libre, avant le délai, dans la limite du nombre de reports
  r.post('/api/me/appointments/:id/reschedule', client, async (req) => {
    const a = await db.one('SELECT * FROM appointments WHERE id = $1 AND client_id = $2', [v.id(req.params.id), req.user.id]);
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable');
    const s = await getSettings();
    const p = appointments.policy(a, s.agenda);
    if (a.status !== 'confirme') throw new HttpError(400, 'Ce rendez-vous ne peut plus être déplacé');
    if (!p.can_cancel) throw new HttpError(400, `Report possible jusqu'à ${s.agenda.change_notice_hours ?? 12} h avant. Écrivez à Annick via la messagerie.`);
    if (!p.can_reschedule) throw new HttpError(400, 'Vous avez déjà déplacé ce rendez-vous. Écrivez à Annick pour trouver un autre horaire.');
    const startsAt = v.instant(req.body.starts_at, 'créneau', { required: true });
    const slot = (await availableSlots()).find((x) => x.starts_at === startsAt);
    if (!slot) throw new HttpError(409, 'Ce créneau n\'est plus disponible. Choisissez-en un autre.');
    const format = v.oneOf(req.body.format, 'format', ['cabinet', 'visio']) || a.format;
    const row = await appointments.reschedule(a, slot.starts_at, format);
    slotFreed(a.starts_at); // l'ancien horaire se libère
    const before = appointments.fmtWhen(a.starts_at);
    const when = appointments.fmtWhen(row.starts_at);
    const where = format === 'visio'
      ? `Le jour J, rejoignez la visio depuis votre espace (ouverte ${video.OPEN_BEFORE_MIN} min avant) : ${video.joinLink(row.id)}\n`
      : (s.cabinet.address ? `Adresse : ${s.cabinet.address}\n` : '');
    notify(req.user.email, 'Votre rendez-vous Vélona a été déplacé', `Bonjour ${req.user.first_name},\n\nVotre rendez-vous du ${before} est déplacé au ${when} (${format === 'visio' ? 'en visio' : 'au cabinet'}).\n${where}\nÀ bientôt,\nAnnick`);
    pushRole('admin', { title: 'Rendez-vous déplacé', body: `${req.user.first_name} ${req.user.last_name} · ${when}`, url: '/cockpit/agenda', tag: `rdv-${row.id}` });
    await notifyAdmins('Rendez-vous déplacé', `${req.user.first_name} ${req.user.last_name} a déplacé son rendez-vous du ${before} au ${when} (${format}).`);
    return { ...row, ...appointments.policy(row, s.agenda) };
  });

  // Questions du client pour Annick, avant un rendez-vous (note du rendez-vous, visible dans son agenda)
  r.put('/api/me/appointments/:id/note', client, async (req) => {
    const note = v.str(req.body.note, 'questions', { max: 1000 });
    const row = await db.one(`UPDATE appointments SET client_note = $1 WHERE id = $2 AND client_id = $3 AND status = 'confirme' AND starts_at > now()
      RETURNING id, client_note`, [note, v.id(req.params.id), req.user.id]);
    if (!row) throw new HttpError(400, 'Ce rendez-vous n’est plus modifiable');
    return row;
  });

  // Calendrier du mois : rendez-vous, livraisons, check-ins, repas notés et habitudes, jour par jour.
  // La grille va du lundi de la première semaine au dimanche de la dernière.
  r.get('/api/me/calendar', client, async (req) => {
    const m = /^(\d{4})-(\d{2})$/.exec(String(req.query.month || ''));
    const month = m ? `${m[1]}-${m[2]}` : todayLocal().slice(0, 7);
    const first = `${month}-01`;
    const next = new Date(`${first}T12:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
    const last = addDays(next.toISOString().slice(0, 10), -1);
    const from = mondayOf(first);
    const to = addDays(mondayOf(last), 6);
    const id = req.user.id;
    const tz = config.timezone;
    const [appts, orders, checkins, meals, habits] = await Promise.all([
      db.many(`SELECT id, starts_at, to_char(starts_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day, format, kind, status, client_note FROM appointments
        WHERE client_id = $1 AND status <> 'annule' AND (starts_at AT TIME ZONE $4)::date BETWEEN $2 AND $3 ORDER BY starts_at`, [id, from, to, tz]),
      db.many(`SELECT id, to_char(delivery_date, 'YYYY-MM-DD') AS day, status, jsonb_array_length(items)::int AS count FROM meal_orders
        WHERE client_id = $1 AND delivery_date BETWEEN $2 AND $3 ORDER BY delivery_date`, [id, from, to]),
      db.many(`SELECT DISTINCT to_char(created_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day FROM checkins
        WHERE client_id = $1 AND (created_at AT TIME ZONE $4)::date BETWEEN $2 AND $3`, [id, from, to, tz]),
      db.many(`SELECT to_char(eaten_on, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM meal_logs
        WHERE client_id = $1 AND eaten_on BETWEEN $2 AND $3 GROUP BY eaten_on`, [id, from, to]),
      db.many(`SELECT to_char(l.day, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM habit_logs l JOIN client_habits h ON h.id = l.habit_id
        WHERE h.client_id = $1 AND l.day BETWEEN $2 AND $3 GROUP BY l.day`, [id, from, to]),
    ]);
    const days = {};
    const at = (d) => (days[d] = days[d] || { appointments: [], deliveries: [], checkin: false, meals: 0, habits: 0 });
    for (const a of appts) at(a.day).appointments.push({ id: a.id, starts_at: a.starts_at, format: a.format, kind: a.kind, status: a.status, client_note: a.client_note });
    for (const o of orders) at(o.day).deliveries.push({ id: o.id, status: o.status, count: o.count });
    for (const c of checkins) at(c.day).checkin = true;
    for (const x of meals) at(x.day).meals = x.n;
    for (const x of habits) at(x.day).habits = x.n;
    return { month, first, last, from, to, today: todayLocal(), days };
  });

  // Fichier à ouvrir avec l'agenda du téléphone (Google Agenda, Calendrier iOS, Outlook…)
  r.get('/api/me/appointments/:id/calendar.ics', client, async (req, res) => {
    const a = await db.one('SELECT * FROM appointments WHERE id = $1 AND client_id = $2', [v.id(req.params.id), req.user.id]);
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable');
    const body = appointments.ics(a, (await getSettings()).cabinet);
    res.writeHead(200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="velona-rendez-vous-${a.id}.ics"`,
      'Cache-Control': 'no-store',
    });
    res.end(body);
  });

  // Entrée dans la salle de visio du rendez-vous (jeton nominatif, valable pendant le créneau)
  r.get('/api/me/appointments/:id/video', client, async (req) => {
    const a = await db.one('SELECT * FROM appointments WHERE id = $1 AND client_id = $2', [v.id(req.params.id), req.user.id]);
    const join = await video.joinAppointment(a, req.user);
    return { ...join, appointment: { id: a.id, starts_at: a.starts_at, duration_min: a.duration_min, kind: a.kind } };
  });

  // ---------- Messagerie ----------
  r.get('/api/me/messages', client, async (req) => {
    return { messages: await messages.list(req.user.id, 'client', v.int(req.query.after, 'après', { min: 0 })) };
  });

  r.post('/api/me/messages', client, async (req) => {
    const body = v.str(req.body.body, 'message', { required: !req.body.photo, max: 4000 }) || '';
    const photo = savePhoto(req.body.photo);
    const m = await db.one('INSERT INTO messages (client_id, sender_id, body, photo) VALUES ($1, $1, $2, $3) RETURNING *', [req.user.id, body, photo]);
    messages.created(m);
    pushRole('admin', { title: `Message de ${req.user.first_name} ${req.user.last_name}`, body: 'Touchez pour ouvrir la conversation.', url: `/cockpit/clients/${req.user.id}`, tag: `msg-${req.user.id}` });
    // Réponse automatique au premier message de la journée
    const s = await getSettings();
    const auto = await db.one(`SELECT id FROM messages WHERE client_id = $1 AND automatic AND created_at > now() - interval '1 day'`, [req.user.id]);
    if (!auto && s.messaging.auto_reply) {
      messages.created(await db.one('INSERT INTO messages (client_id, sender_id, body, automatic) VALUES ($1, NULL, $2, true) RETURNING *', [req.user.id, s.messaging.auto_reply]));
    }
    return m;
  });

  // ---------- Factures ----------
  r.get('/api/me/invoices', client, async (req) => ({
    invoices: await db.many('SELECT * FROM invoices WHERE client_id = $1 ORDER BY issued_at DESC', [req.user.id]),
    payment: (await getSettings()).payment,
  }));

  // Facture en PDF
  r.get('/api/me/invoices/:id/pdf', client, async (req, res) => {
    const inv = await db.one('SELECT * FROM invoices WHERE id = $1 AND client_id = $2', [v.id(req.params.id), req.user.id]);
    if (!inv) throw new HttpError(404, 'Facture introuvable');
    documents.sendPdf(res, documents.invoicePdf(inv, req.user, await getSettings()), `facture-${inv.number}.pdf`);
  });

  r.post('/api/me/invoices/:id/declare', client, async (req) => {
    const method = v.oneOf(req.body.method, 'moyen de paiement', ['mvola', 'orange_money', 'airtel_money', 'especes', 'virement'], { required: true });
    const ref = v.str(req.body.ref, 'référence', { required: method !== 'especes', max: 100 });
    const inv = await db.one(`UPDATE invoices SET status = 'declaree', method = $1, payment_ref = $2, declared_at = now()
      WHERE id = $3 AND client_id = $4 AND status = 'en_attente' RETURNING *`, [method, ref, v.id(req.params.id), req.user.id]);
    if (!inv) throw new HttpError(400, 'Cette facture ne peut pas être déclarée payée');
    pushRole('admin', { title: 'Paiement déclaré', body: `${req.user.first_name} ${req.user.last_name} · facture ${inv.number}`, url: '/cockpit/factures', tag: `facture-${inv.id}` });
    return inv;
  });

  // ---------- Mes données (loi n° 2014-038) ----------
  // Droit d'accès : toutes les données du compte dans un fichier JSON lisible et réutilisable.
  r.get('/api/me/export', client, async (req, res) => {
    const id = req.user.id;
    const [user, profile, consultations, programs, checkins, appts, menus, subscription, orders, msgs, invoices, tests, journal, ratings, waiting, habits, wins] = await Promise.all([
      db.one('SELECT id, email, phone, first_name, last_name, created_at, last_login_at FROM users WHERE id = $1', [id]),
      db.one('SELECT * FROM client_profiles WHERE user_id = $1', [id]),
      // Les notes internes d'Annick (aide-mémoire de travail) ne font pas partie du dossier transmis
      db.many(`SELECT id, consulted_at, weight, height, waist, hip, bp, hr, fat_pct, muac, peds, glucose, albumin, cholesterol, triglycerides,
        hemoglobin, bio_date, other_tests, observations, assessment, conclusion, program_prescribed, meals_prescribed, next_appointment
        FROM consultations WHERE client_id = $1 ORDER BY consulted_at`, [id]),
      db.many('SELECT kind, start_date, end_date, goal_label, metric, start_value, target_value, status FROM programs WHERE client_id = $1 ORDER BY start_date', [id]),
      db.many('SELECT created_at, weight, waist, energy, sleep, glucose, bp, note, photo, review_note FROM checkins WHERE client_id = $1 ORDER BY created_at', [id]),
      db.many('SELECT starts_at, duration_min, format, kind, status, client_note FROM appointments WHERE client_id = $1 ORDER BY starts_at', [id]),
      db.many('SELECT week_start, items, note FROM menu_plans WHERE client_id = $1 ORDER BY week_start', [id]),
      db.one('SELECT formula, delivery_days, address, quartier, instructions, status, delivery_lat, delivery_lng, started_at FROM meal_subscriptions WHERE client_id = $1', [id]),
      db.many('SELECT delivery_date, items, status, address, quartier FROM meal_orders WHERE client_id = $1 ORDER BY delivery_date', [id]),
      db.many('SELECT created_at, (sender_id = client_id) AS from_me, automatic, body, photo FROM messages WHERE client_id = $1 ORDER BY created_at', [id]),
      db.many('SELECT number, label, items, amount_mga, status, method, payment_ref, issued_at, due_date, paid_at FROM invoices WHERE client_id = $1 ORDER BY issued_at', [id]),
      db.many('SELECT created_at, score, answers FROM vitality_tests WHERE user_id = $1 ORDER BY created_at', [id]),
      db.many('SELECT eaten_on, slot, note, photo, created_at, comment, commented_at FROM meal_logs WHERE client_id = $1 ORDER BY eaten_on, created_at', [id]),
      db.many('SELECT r.rating, r.comment, r.created_at, m.name AS plat FROM meal_ratings r JOIN meals m ON m.id = r.meal_id WHERE r.client_id = $1 ORDER BY r.created_at', [id]),
      db.one('SELECT kind, format, note, created_at FROM waitlist WHERE client_id = $1', [id]),
      db.many(`SELECT h.code, h.active, to_char(l.day, 'YYYY-MM-DD') AS jour FROM client_habits h LEFT JOIN habit_logs l ON l.habit_id = h.id
        WHERE h.client_id = $1 ORDER BY h.code, l.day`, [id]),
      db.many('SELECT code, unlocked_at, shared_at FROM client_achievements WHERE client_id = $1 ORDER BY unlocked_at', [id]),
    ]);
    const data = {
      exported_at: new Date().toISOString(),
      note: 'Données de votre compte Vélona. Les photos sont désignées par leur nom de fichier ; elles restent visibles dans votre espace.',
      compte: user, fiche_de_renseignements: profile, consultations, programmes: programs, check_ins: checkins, rendez_vous: appts,
      menus, formule_repas: subscription, livraisons: orders, messages: msgs, factures: invoices, tests_de_vitalite: tests, journal_des_repas: journal, notes_des_plats: ratings, liste_d_attente: waiting, habitudes: habits, reussites: wins,
    };
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="velona-mes-donnees-${todayLocal()}.json"`,
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(data, null, 2));
  });

  // Droit à l'effacement : suppression définitive du compte et des données de santé.
  // Seules les factures sont conservées (obligation comptable), rattachées au nom du client.
  r.post('/api/me/delete', client, async (req, res) => {
    rateLimit('delete-account:' + req.user.id, 5);
    const password = v.str(req.body.password, 'mot de passe', { required: true, max: 200 });
    if (req.body.confirm !== 'SUPPRIMER') throw new HttpError(400, 'Tapez SUPPRIMER pour confirmer', { field: 'confirmation' });
    const u = await db.one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!verifyPassword(password, u.password_hash)) throw new HttpError(400, 'Mot de passe incorrect', { field: 'mot de passe' });
    if (await unpaidInvoices(req.user.id)) throw new HttpError(400, 'Une facture est encore en attente de règlement. Réglez-la ou écrivez à Annick avant de supprimer votre compte.');

    const id = req.user.id;
    await eraseClient(id);
    const who = `${req.user.first_name} ${req.user.last_name}`.trim();
    pushRole('admin', { title: 'Compte supprimé', body: `${who} a supprimé son compte`, url: '/cockpit/clients', tag: `compte-${id}` });
    await notifyAdmins('Un client a supprimé son compte', `${who} a supprimé son compte Vélona. Ses données de suivi ont été effacées ; ses factures sont conservées.`);
    res.setHeader('Set-Cookie', `vsid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.cookieSecure ? '; Secure' : ''}`);
    return { ok: true };
  });

  r.get('/api/me/next-weeks', client, async () => {
    const ws = mondayOf(todayLocal());
    return { weeks: [addDays(ws, -7), ws, addDays(ws, 7)] };
  });
};

module.exports.cleanProfile = cleanProfile;
module.exports.updateProfile = updateProfile;
module.exports.progress = progress;
module.exports.menuWithMeals = menuWithMeals;
module.exports.eraseClient = eraseClient;
module.exports.unpaidInvoices = unpaidInvoices;
module.exports.ERASED_DOMAIN = ERASED_DOMAIN;
