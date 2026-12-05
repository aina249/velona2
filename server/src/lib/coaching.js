'use strict';
// Accompagnement du client : tout ce que l'accueil affiche au-delà des données brutes.
// Chaque valeur est calculée à partir des données réelles du client (check-ins, menus, journal,
// livraisons, factures, test de vitalité, fiches publiées) ; rien n'est inventé.
// Les recommandations sont des règles simples et explicables (le client voit pourquoi).

const { db, config, todayLocal, addDays, mondayOf } = require('./core');
const { itemDate } = require('./domain');

const SLOT_ORDER = ['petit-dejeuner', 'dejeuner', 'collation', 'diner'];
const SLOT_LABEL = { 'petit-dejeuner': 'Petit-déjeuner', dejeuner: 'Déjeuner', collation: 'Collation', diner: 'Dîner' };

// Thèmes du test de vitalité, dans l'ordre des 12 questions (client/src/pages/public/Test.jsx),
// avec la catégorie de fiche conseil correspondante
const VITALITY_TOPICS = [
  ['Énergie', 'habitudes'], ['Repas réguliers', 'habitudes'], ['Petit-déjeuner', 'alimentation'], ['Légumes et fruits', 'alimentation'],
  ['Hydratation', 'hydratation'], ['Boissons sucrées', 'alimentation'], ['Fritures et snacks', 'alimentation'], ['Sommeil', 'habitudes'],
  ['Activité physique', 'habitudes'], ['Stress', 'habitudes'], ['Digestion', 'alimentation'], ['Grignotage', 'habitudes'],
];

// Date locale (Antananarivo) « AAAA-MM-JJ » d'un instant
function localDate(ts) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
}
// « lundi 7 décembre » pour une date « AAAA-MM-JJ »
const dayLabel = (d, opts = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...opts }).format(new Date(`${d}T12:00:00Z`));
const mga = (n) => `${Number(n || 0).toLocaleString('fr-FR')} MGA`;

/**
 * Série hebdomadaire de check-ins, bienveillante : la semaine en cours ne casse pas la série tant
 * qu'elle n'est pas finie, et une semaine sans check-in est tolérée une fois toutes les 4 semaines
 * (voyage, maladie, imprévu). Deux absences rapprochées arrêtent la série.
 * @param {string[]} dates dates locales des check-ins
 */
function weekStreak(dates, today = todayLocal()) {
  const weeks = new Set(dates.map((d) => mondayOf(d)));
  const thisWeek = mondayOf(today);
  const thisWeekDone = weeks.has(thisWeek);
  if (!weeks.size) return { weeks: 0, this_week_done: false, pause_weeks: 0 };
  const first = [...weeks].sort()[0];
  let w = thisWeekDone ? thisWeek : addDays(thisWeek, -7);
  let count = 0;
  const pauses = [];
  while (w >= first) {
    if (weeks.has(w)) count++;
    else {
      const last = pauses[pauses.length - 1];
      // Deux absences à moins de 4 semaines d'écart : fin de la série
      if (last && (Date.parse(last) - Date.parse(w)) / (7 * 86400000) < 4) break;
      pauses.push(w);
    }
    w = addDays(w, -7);
  }
  // Une absence tout au bout (avant le premier check-in compté) ne fait pas partie de la série
  return { weeks: count, this_week_done: thisWeekDone, pause_weeks: count ? pauses.length : 0 };
}

// Dernier retour d'Annick : commentaire de check-in ou message écrit par l'équipe (pas la réponse automatique)
async function annickWord(clientId) {
  const [review, message] = await Promise.all([
    db.one(`SELECT review_note AS body, reviewed_at AS at, created_at AS about FROM checkins
      WHERE client_id = $1 AND review_note IS NOT NULL AND review_note <> '' ORDER BY reviewed_at DESC NULLS LAST LIMIT 1`, [clientId]),
    db.one(`SELECT body, created_at AS at FROM messages
      WHERE client_id = $1 AND sender_id IS NOT NULL AND sender_id <> client_id AND NOT automatic AND body <> ''
      ORDER BY created_at DESC LIMIT 1`, [clientId]),
  ]);
  const pick = [review && { ...review, source: 'checkin' }, message && { ...message, source: 'message' }]
    .filter(Boolean).sort((a, b) => new Date(b.at) - new Date(a.at))[0];
  if (!pick) return null;
  return {
    body: pick.body, at: pick.at, source: pick.source,
    context: pick.source === 'checkin' ? `Sur votre check-in du ${dayLabel(localDate(pick.about), { day: 'numeric', month: 'long' })}` : 'Dans votre messagerie',
  };
}

// Repas prévus aujourd'hui (menus d'Annick), livrés ou non, déjà notés ou non dans le journal
async function todayMeals(clientId, today = todayLocal()) {
  const week = mondayOf(today);
  const day = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = lundi
  const [plan, orders, logs] = await Promise.all([
    db.one('SELECT items FROM menu_plans WHERE client_id = $1 AND week_start = $2', [clientId, week]),
    db.many(`SELECT delivery_date, items FROM meal_orders WHERE client_id = $1 AND delivery_date BETWEEN $2 AND $3 AND status NOT IN ('saute', 'incident')`, [clientId, addDays(today, -6), today]),
    db.many('SELECT DISTINCT slot FROM meal_logs WHERE client_id = $1 AND eaten_on = $2', [clientId, today]),
  ]);
  if (!plan) return { has_menu: false, items: [], logged: logs.map((l) => l.slot) };
  const items = plan.items.filter((i) => i.day === day);
  const ids = [...new Set(items.map((i) => i.meal_id).filter(Boolean))];
  const meals = ids.length ? await db.many('SELECT id, name, description, photo FROM meals WHERE id = ANY($1::int[])', [ids]) : [];
  const byId = new Map(meals.map((m) => [m.id, m]));
  const delivered = new Set(orders.flatMap((o) => o.items.filter((i) => itemDate(o, i) === today).map((i) => i.slot)));
  const logged = new Set(logs.map((l) => l.slot));
  return {
    has_menu: true,
    items: items.sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot)).map((i) => ({
      slot: i.slot, slot_label: SLOT_LABEL[i.slot] || i.slot,
      name: byId.get(i.meal_id) ? byId.get(i.meal_id).name : 'Plat à définir',
      description: byId.get(i.meal_id) ? byId.get(i.meal_id).description : null,
      photo: byId.get(i.meal_id) ? byId.get(i.meal_id).photo : null,
      delivered: delivered.has(i.slot), logged: logged.has(i.slot),
    })),
  };
}

// Tâches de la semaine, triées par échéance
async function weekTodo(clientId, { checkinDue, daysSince, skipPolicy, unread }, today = todayLocal()) {
  const todo = [];
  if (checkinDue) {
    todo.push({ kind: 'checkin', title: 'Check-in de la semaine', when: daysSince === null ? '2 minutes pour noter votre point de départ' : `Dernier relevé il y a ${daysSince} jours`, to: '/app/checkin' });
  }
  const orders = await db.many(`SELECT id, delivery_date, status FROM meal_orders
    WHERE client_id = $1 AND status = 'a_preparer' AND delivery_date BETWEEN $2 AND $3 ORDER BY delivery_date LIMIT 2`, [clientId, today, addDays(today, 7)]);
  for (const o of orders) {
    const p = skipPolicy(o);
    if (p.can_skip) {
      todo.push({ kind: 'delivery', title: `Livraison du ${dayLabel(o.delivery_date, { weekday: 'long', day: 'numeric' })} : confirmer ou sauter`, when: `Modifiable jusqu’au ${dayLabel(p.skip_deadline, { weekday: 'long', day: 'numeric' })}`, to: '/app/repas' });
    }
  }
  const inv = await db.one(`SELECT number, amount_mga, due_date FROM invoices WHERE client_id = $1 AND status = 'en_attente' ORDER BY due_date NULLS LAST LIMIT 1`, [clientId]);
  if (inv) todo.push({ kind: 'invoice', title: `Facture ${inv.number} · ${mga(inv.amount_mga)}`, when: inv.due_date ? `À régler avant le ${dayLabel(inv.due_date, { day: 'numeric', month: 'long' })}` : 'À régler', to: '/app/factures' });
  if (unread) todo.push({ kind: 'message', title: unread > 1 ? `${unread} nouveaux messages d’Annick` : 'Un nouveau message d’Annick', when: 'À lire dans la messagerie', to: '/app/messages' });
  return todo;
}

// Fiche conseil publiée la plus récente d'une catégorie (sans répéter une fiche déjà proposée)
async function tipFor(category, used) {
  const rows = await db.many('SELECT id, title FROM tips WHERE published AND category = $1 ORDER BY published_at DESC LIMIT 5', [category]);
  const t = rows.find((r) => !used.has(r.id));
  if (t) used.add(t.id);
  return t || null;
}

/**
 * Recommandations (3 au plus), chacune avec sa raison, tirées des données du client.
 */
async function recommendations(clientId, { checkins, nextAppt }, today = todayLocal()) {
  const recos = [];
  const used = new Set();
  // 1. Rendez-vous dans les 7 jours : le préparer
  if (nextAppt && new Date(nextAppt.starts_at).getTime() - Date.now() < 7 * 86400000) {
    const d = dayLabel(localDate(nextAppt.starts_at), { weekday: 'long', day: 'numeric', month: 'long' });
    recos.push({ why: 'Rendez-vous', tone: 'green', title: nextAppt.kind === 'bilan' ? 'Préparer votre bilan' : 'Préparer votre rendez-vous', text: `Le ${d} : notez vos questions et vos ressentis pour Annick.`, to: '/app/rdv', cta: 'Préparer' });
  }
  // 2. Sommeil « faible » ou « moyen » sur les 3 derniers relevés renseignés
  const sleep = checkins.filter((c) => c.sleep).slice(0, 3);
  if (sleep.length === 3 && sleep.every((c) => c.sleep !== 'bon')) {
    const tip = await tipFor('habitudes', used);
    recos.push({ why: 'Votre sommeil', tone: 'blue', title: tip ? tip.title : 'Mieux dormir', text: 'Sommeil « faible » ou « moyen » sur vos 3 derniers check-ins.', to: tip ? `/app/conseils/${tip.id}` : '/app/messages', cta: tip ? 'Lire la fiche' : 'En parler à Annick' });
  }
  // 3. Énergie basse (2 ou moins) sur les 2 derniers relevés renseignés
  const energy = checkins.filter((c) => c.energy !== null && c.energy !== undefined).slice(0, 2);
  if (energy.length === 2 && energy.every((c) => c.energy <= 2)) {
    const tip = await tipFor('alimentation', used);
    recos.push({ why: 'Votre énergie', tone: 'terra', title: tip ? tip.title : 'Retrouver de l’énergie', text: 'Énergie à 2 sur 5 ou moins sur vos 2 derniers check-ins.', to: tip ? `/app/conseils/${tip.id}` : '/app/messages', cta: tip ? 'Lire la fiche' : 'En parler à Annick' });
  }
  // 4. Axe le plus faible du dernier test de vitalité
  const test = await db.one('SELECT answers FROM vitality_tests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [clientId]);
  if (test && Array.isArray(test.answers) && test.answers.length === VITALITY_TOPICS.length) {
    let weakest = 0;
    test.answers.forEach((a, i) => { if (a < test.answers[weakest]) weakest = i; });
    if (test.answers[weakest] < 3) {
      const [topic, category] = VITALITY_TOPICS[weakest];
      const tip = await tipFor(category, used);
      recos.push({ why: 'Test de vitalité', tone: 'terra', title: tip ? tip.title : topic, text: `Votre axe à travailler en priorité : ${topic.toLowerCase()}.`, to: tip ? `/app/conseils/${tip.id}` : '/app/conseils', cta: tip ? 'Lire la fiche' : 'Voir les conseils' });
    }
  }
  // 5. Journal vide depuis 7 jours
  const logs = await db.one('SELECT count(*)::int AS n FROM meal_logs WHERE client_id = $1 AND eaten_on >= $2', [clientId, addDays(today, -6)]);
  if (!logs.n) recos.push({ why: 'Journal des repas', tone: 'green', title: 'Notez un repas', text: 'Une photo de votre assiette suffit : Annick vous conseille.', to: '/app/journal', cta: 'Ouvrir le journal' });
  return recos.slice(0, 3);
}

// Indicateurs de la semaine
async function indicators(clientId, { checkins }, today = todayLocal()) {
  const [first, journal] = await Promise.all([
    db.one('SELECT energy FROM checkins WHERE client_id = $1 AND energy IS NOT NULL ORDER BY created_at LIMIT 1', [clientId]),
    db.one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE comment IS NOT NULL)::int AS commented FROM meal_logs
      WHERE client_id = $1 AND eaten_on >= $2`, [clientId, addDays(today, -6)]),
  ]);
  const recent = checkins.filter((c) => c.energy !== null && c.energy !== undefined).slice(0, 3);
  const avg = recent.length ? Math.round((recent.reduce((s, c) => s + c.energy, 0) / recent.length) * 10) / 10 : null;
  return {
    energy: avg === null ? null : { avg, since_start: first && recent.length ? Math.round((avg - first.energy) * 10) / 10 : null },
    journal_7d: journal,
  };
}

module.exports = { weekStreak, annickWord, todayMeals, weekTodo, recommendations, indicators, localDate, VITALITY_TOPICS };
