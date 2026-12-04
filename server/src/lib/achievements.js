'use strict';
// Réussites du client (badges, étapes du parcours, célébrations).
// Chaque critère se calcule sur les données réelles du client. Un badge obtenu est enregistré dans
// client_achievements et reste acquis. Quand la vraie date est connue (premier check-in, premier repas
// noté…), c'est elle qui est conservée ; sinon, la date du jour où le critère a été constaté.

const { db, addDays, mondayOf, todayLocal } = require('./core');
const { localDate, weekStreak } = require('./coaching');

const fr = (n, d = 1) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d });

// Plus longue suite de semaines consécutives avec au moins un check-in (sur tout l'historique)
function bestWeekRun(dates) {
  const weeks = [...new Set(dates.map((d) => mondayOf(d)))].sort();
  let best = 0; let run = 0; let prev = null; let at = null; let bestAt = null;
  for (const w of weeks) {
    run = prev && addDays(prev, 7) === w ? run + 1 : 1;
    prev = w;
    at = w;
    if (run > best) { best = run; bestAt = at; }
  }
  return { best, at: bestAt };
}

// Date du check-in qui a complété, pour la première fois, n semaines consécutives
function weekRunReachedAt(checkins, dates, n) {
  const firstOfWeek = new Map();
  checkins.forEach((c, i) => { const w = mondayOf(dates[i]); if (!firstOfWeek.has(w)) firstOfWeek.set(w, c.created_at); });
  let run = 0; let prev = null;
  for (const w of [...firstOfWeek.keys()].sort()) {
    run = prev && addDays(prev, 7) === w ? run + 1 : 1;
    prev = w;
    if (run >= n) return firstOfWeek.get(w);
  }
  return null;
}

// Date du premier check-in qui a atteint p % du chemin vers l'objectif du programme
function goalReachedAt(program, checkins, p) {
  if (!program || program.start_value === null || program.target_value === null) return null;
  const start = parseFloat(program.start_value); const target = parseFloat(program.target_value);
  if (start === target) return null;
  const hit = checkins.find((c) => c[program.metric] !== null && c[program.metric] !== undefined
    && ((start - parseFloat(c[program.metric])) / (start - target)) * 100 >= p);
  return hit ? hit.created_at : null;
}

// Date du jour qui a complété, pour la première fois, n jours consécutifs de journal
function dayRunReachedAt(days, n) {
  const list = [...new Set(days)].sort();
  let run = 0; let prev = null;
  for (const d of list) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    prev = d;
    if (run >= n) return d + 'T18:00:00Z';
  }
  return null;
}

// Plus longue suite de jours consécutifs avec au moins un repas noté
function bestDayRun(days) {
  const list = [...new Set(days)].sort();
  let best = 0; let run = 0; let prev = null; let bestAt = null;
  for (const d of list) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    prev = d;
    if (run > best) { best = run; bestAt = d; }
  }
  return { best, at: bestAt };
}

// Avancement vers l'objectif du programme (même calcul que l'accueil)
function goalPct(program, checkins) {
  if (!program || program.start_value === null || program.target_value === null) return null;
  const key = program.metric;
  const last = [...checkins].reverse().find((c) => c[key] !== null && c[key] !== undefined);
  const start = parseFloat(program.start_value);
  const target = parseFloat(program.target_value);
  const current = last ? parseFloat(last[key]) : start;
  if (start === target) return 100;
  return Math.max(0, Math.min(100, Math.round(((start - current) / (start - target)) * 100)));
}

// Données nécessaires au calcul, en quelques requêtes
async function loadContext(clientId) {
  const today = todayLocal();
  const [checkins, logs, rating, program, bilan, habitWeek] = await Promise.all([
    db.many('SELECT created_at, weight, waist, energy, sleep, glucose FROM checkins WHERE client_id = $1 ORDER BY created_at', [clientId]),
    db.many(`SELECT to_char(eaten_on, 'YYYY-MM-DD') AS day, created_at FROM meal_logs WHERE client_id = $1 ORDER BY created_at`, [clientId]),
    db.one('SELECT count(*)::int AS n, min(created_at) AS first FROM meal_ratings WHERE client_id = $1', [clientId]),
    db.one(`SELECT * FROM programs WHERE client_id = $1 AND status IN ('actif', 'termine') ORDER BY (status = 'actif') DESC, start_date DESC LIMIT 1`, [clientId]),
    db.one(`SELECT min(d) AS at FROM (
        SELECT starts_at AS d FROM appointments WHERE client_id = $1 AND kind = 'bilan' AND status = 'termine'
        UNION ALL SELECT consulted_at::timestamptz FROM consultations WHERE client_id = $1) x`, [clientId]),
    db.one(`SELECT min(wk) AS at FROM (
        SELECT date_trunc('week', l.day) AS wk FROM habit_logs l JOIN client_habits h ON h.id = l.habit_id
        WHERE h.client_id = $1 GROUP BY h.id, date_trunc('week', l.day) HAVING count(*) >= 7) x`, [clientId]),
  ]);
  const dates = checkins.map((c) => localDate(c.created_at));
  return { today, checkins, dates, logs, rating, program, bilan, habitWeek };
}

// Suite de relevés consécutifs vérifiant une condition ; renvoie la date du relevé qui complète la suite
function consecutive(checkins, n, ok) {
  let run = 0;
  for (const c of checkins) {
    run = ok(c) ? run + 1 : 0;
    if (run >= n) return { done: true, at: c.created_at, run };
  }
  return { done: false, run };
}

/**
 * Définition des badges. check(ctx) → { done, at?, progress?, pct? }
 * progress / pct : avancement montré tant que le badge n'est pas obtenu.
 */
const BADGES = [
  // Régularité
  { code: 'premier_checkin', cat: 'regularite', icon: 'check', name: 'Premier check-in', rule: 'Votre point de départ est noté.', milestone: false,
    check: (x) => ({ done: x.checkins.length > 0, at: x.checkins[0] && x.checkins[0].created_at, progress: 'Faites votre premier check-in', pct: 0 }) },
  ...[4, 8, 12].map((n) => ({
    code: `serie_${n}`, cat: 'regularite', icon: 'bolt', name: `${n} semaines d’affilée`, rule: `${n} semaines de check-in sans interruption.`, milestone: true,
    check: (x) => {
      const best = Math.max(bestWeekRun(x.dates).best, weekStreak(x.dates, x.today).weeks);
      return { done: best >= n, at: weekRunReachedAt(x.checkins, x.dates, n), progress: `${Math.min(best, n)} sur ${n} semaines`, pct: Math.round((Math.min(best, n) / n) * 100) };
    },
  })),
  // Repas
  { code: 'premier_repas', cat: 'repas', icon: 'camera', name: 'Premier repas noté', rule: 'Une photo ou une description dans le journal.', milestone: false,
    check: (x) => ({ done: x.logs.length > 0, at: x.logs[0] && x.logs[0].created_at, progress: 'Notez un repas dans le journal', pct: 0 }) },
  { code: 'semaine_journal', cat: 'repas', icon: 'camera', name: 'Semaine de journal', rule: 'Au moins un repas noté 7 jours de suite.', milestone: true,
    check: (x) => { const days = x.logs.map((l) => l.day); const r = bestDayRun(days); return { done: r.best >= 7, at: dayRunReachedAt(days, 7), progress: `${Math.min(r.best, 7)} jours sur 7`, pct: Math.round((Math.min(r.best, 7) / 7) * 100) }; } },
  { code: 'repas_50', cat: 'repas', icon: 'camera', name: '50 repas notés', rule: 'Le journal devient une habitude.', milestone: true,
    check: (x) => ({ done: x.logs.length >= 50, at: x.logs[49] && x.logs[49].created_at, progress: `${Math.min(x.logs.length, 50)} sur 50`, pct: Math.round((Math.min(x.logs.length, 50) / 50) * 100) }) },
  { code: 'premier_avis', cat: 'repas', icon: 'star', name: 'Plat noté', rule: 'Votre avis sur un plat livré.', milestone: false,
    check: (x) => ({ done: x.rating.n > 0, at: x.rating.first, progress: 'Notez un plat après une livraison', pct: 0 }) },
  // Objectif (programme avec objectif chiffré)
  ...[25, 50, 75, 100].map((p) => ({
    code: `objectif_${p}`, cat: 'objectif', icon: p === 100 ? 'star' : 'scale', name: p === 100 ? 'Objectif atteint' : `${p} % du chemin`,
    rule: p === 100 ? 'L’objectif chiffré de votre programme.' : `${p} % du chemin vers votre objectif.`, milestone: true,
    check: (x) => {
      const pct = goalPct(x.program, x.checkins);
      if (pct === null) return { done: false, progress: 'Avec votre programme', pct: 0 };
      return { done: pct >= p, at: goalReachedAt(x.program, x.checkins, p), progress: `${pct} % du chemin`, pct: Math.round((Math.min(pct, p) / p) * 100) };
    },
  })),
  // Bien-être (au-delà du poids)
  { code: 'energie', cat: 'bienetre', icon: 'bolt', name: 'Énergie retrouvée', rule: 'Énergie à 4 sur 5 ou plus, deux check-ins de suite.', milestone: true,
    check: (x) => { const r = consecutive(x.checkins.filter((c) => c.energy !== null), 2, (c) => c.energy >= 4); return { done: r.done, at: r.at, progress: `${r.run} sur 2 check-ins`, pct: r.run * 50 }; } },
  { code: 'sommeil', cat: 'bienetre', icon: 'moon', name: 'Bien dormir', rule: 'Sommeil « bon » sur 3 check-ins de suite.', milestone: true,
    check: (x) => { const r = consecutive(x.checkins.filter((c) => c.sleep), 3, (c) => c.sleep === 'bon'); return { done: r.done, at: r.at, progress: `${r.run} sur 3 check-ins`, pct: Math.round((r.run / 3) * 100) }; } },
  { code: 'taille_5', cat: 'bienetre', icon: 'ruler', name: '−5 cm de tour de taille', rule: 'Mesuré lors de vos check-ins.', milestone: true,
    check: (x) => {
      const w = x.checkins.filter((c) => c.waist !== null);
      if (w.length < 2) return { done: false, progress: 'Notez votre tour de taille', pct: 0 };
      const first = parseFloat(w[0].waist);
      const hit = w.find((c) => first - parseFloat(c.waist) >= 5);
      const best = Math.max(0, first - Math.min(...w.map((c) => parseFloat(c.waist))));
      return { done: !!hit, at: hit && hit.created_at, progress: `−${fr(best)} cm sur 5`, pct: Math.round((Math.min(best, 5) / 5) * 100) };
    } },
  { code: 'habitude_semaine', cat: 'bienetre', icon: 'check', name: 'Habitude tenue', rule: 'Une habitude cochée les 7 jours d’une semaine.', milestone: true,
    check: (x) => ({ done: !!x.habitWeek.at, at: x.habitWeek.at ? addDays(localDate(x.habitWeek.at), 6) + 'T18:00:00Z' : null, progress: 'Cochez une habitude 7 jours sur 7', pct: 0 }) },
  // Parcours
  { code: 'bilan', cat: 'parcours', icon: 'heart', name: 'Bilan réalisé', rule: 'Votre premier rendez-vous avec Annick.', milestone: false,
    check: (x) => ({ done: !!x.bilan.at, at: x.bilan.at, progress: 'Réservez votre bilan', pct: 0 }) },
  { code: 'mi_parcours', cat: 'parcours', icon: 'clock', name: 'Mi-parcours', rule: 'La moitié de votre programme.', milestone: true,
    check: (x) => {
      if (!x.program) return { done: false, progress: 'Avec votre programme', pct: 0 };
      const days = parseInt(x.program.kind, 10);
      const elapsed = Math.max(0, Math.round((Date.parse(x.today) - Date.parse(x.program.start_date)) / 86400000));
      const half = Math.ceil(days / 2);
      return { done: elapsed >= half, at: elapsed >= half ? addDays(x.program.start_date, half) + 'T09:00:00Z' : null, progress: `Jour ${Math.min(elapsed, half)} sur ${half}`, pct: Math.round((Math.min(elapsed, half) / half) * 100) };
    } },
  { code: 'programme_fini', cat: 'parcours', icon: 'star', name: 'Programme terminé', rule: 'Votre programme mené jusqu’au bout, avec un check-in dans ses 2 dernières semaines.', milestone: true,
    check: (x) => {
      if (!x.program) return { done: false, progress: 'Avec votre programme', pct: 0 };
      const days = parseInt(x.program.kind, 10);
      const elapsed = Math.max(0, Math.round((Date.parse(x.today) - Date.parse(x.program.start_date)) / 86400000));
      const ended = x.program.end_date <= x.today;
      // Le temps qui passe ne suffit pas : un check-in entre 13 jours avant la fin et 7 jours après
      const lastCheck = x.dates.filter((d) => d >= addDays(x.program.end_date, -13) && d <= addDays(x.program.end_date, 7)).sort()[0];
      const done = ended && !!lastCheck;
      const day = Math.min(elapsed + 1, days); // le jour du début est le jour 1
      return { done, at: done ? (lastCheck > x.program.end_date ? lastCheck : x.program.end_date) + 'T09:00:00Z' : null,
        progress: ended && !done ? 'Un check-in pour clore votre programme' : `Jour ${day} sur ${days}`, pct: ended && !done ? 95 : Math.round((day / days) * 100) };
    } },
];

const CATEGORIES = { regularite: 'Régularité', repas: 'Repas', objectif: 'Objectif', bienetre: 'Bien-être', parcours: 'Parcours' };

// Étapes du parcours : chacune regroupe des badges
const STAGES = [
  { n: 1, name: 'Premiers pas', text: 'Bilan réalisé et premier check-in.', codes: ['bilan', 'premier_checkin'] },
  { n: 2, name: 'La régularité', text: '4 semaines de check-in d’affilée et une semaine de journal.', codes: ['serie_4', 'semaine_journal'] },
  { n: 3, name: 'Mi-parcours', text: 'La moitié du programme et 50 % du chemin vers l’objectif.', codes: ['mi_parcours', 'objectif_50'] },
  { n: 4, name: 'L’ancrage', text: 'Programme terminé : vos nouvelles habitudes sont installées.', codes: ['programme_fini'] },
];

// Ordre de priorité des célébrations (la plus marquante d'abord)
const CELEBRATE_ORDER = ['objectif_100', 'programme_fini', 'objectif_75', 'objectif_50', 'mi_parcours', 'serie_12', 'serie_8', 'taille_5',
  'energie', 'sommeil', 'objectif_25', 'serie_4', 'semaine_journal', 'habitude_semaine', 'repas_50'];

/**
 * Calcule les réussites, enregistre les nouvelles, et renvoie l'état complet.
 */
async function evaluate(clientId) {
  const ctx = await loadContext(clientId);
  const stored = new Map((await db.many('SELECT code, unlocked_at, seen_at, shared_at FROM client_achievements WHERE client_id = $1', [clientId]))
    .map((r) => [r.code, r]));
  const results = BADGES.map((b) => ({ b, r: b.check(ctx) }));
  // Nouveaux badges : enregistrés avec leur vraie date si elle est connue
  const fresh = results.filter(({ b, r }) => r.done && !stored.has(b.code));
  for (const { b, r } of fresh) {
    const row = await db.one(`INSERT INTO client_achievements (client_id, code, unlocked_at) VALUES ($1, $2, coalesce($3::timestamptz, now()))
      ON CONFLICT (client_id, code) DO NOTHING RETURNING code, unlocked_at, seen_at, shared_at`, [clientId, b.code, r.at || null]);
    if (row) stored.set(b.code, row);
  }
  const badges = results.map(({ b, r }) => {
    const s = stored.get(b.code);
    return {
      code: b.code, category: b.cat, category_label: CATEGORIES[b.cat], icon: b.icon, name: b.name, rule: b.rule, milestone: b.milestone,
      earned: !!s, unlocked_at: s ? s.unlocked_at : null, seen: !!(s && s.seen_at), shared: !!(s && s.shared_at),
      progress: s ? null : r.progress, pct: s ? 100 : Math.max(0, Math.min(99, r.pct || 0)),
    };
  });
  const earned = (code) => badges.find((x) => x.code === code).earned;
  let currentFound = false;
  const stages = STAGES.map((s) => {
    const done = s.codes.every(earned);
    const state = done ? 'done' : currentFound ? 'next' : 'now';
    if (!done) currentFound = true;
    return { ...s, state, done_count: s.codes.filter(earned).length, total: s.codes.length };
  });
  const unseen = badges.filter((x) => x.earned && !x.seen);
  const celebrate = unseen.filter((x) => x.milestone).sort((a, b) => CELEBRATE_ORDER.indexOf(a.code) - CELEBRATE_ORDER.indexOf(b.code))[0] || null;
  return { badges, stages, unseen_count: unseen.length, celebrate, facts: celebrationFacts(ctx) };
}

// Quelques faits réels pour accompagner la célébration (aucun chiffre inventé)
function celebrationFacts(ctx) {
  const facts = [];
  const streak = weekStreak(ctx.dates, ctx.today).weeks;
  if (streak >= 2) facts.push(`${streak} semaines de check-in d’affilée`);
  const energy = ctx.checkins.filter((c) => c.energy !== null);
  if (energy.length >= 2) {
    const first = energy[0].energy; const last = energy[energy.length - 1].energy;
    if (last > first) facts.push(`énergie passée de ${first} à ${last} sur 5`);
  }
  if (ctx.logs.length >= 5) facts.push(`${ctx.logs.length} repas notés dans votre journal`);
  return facts.slice(0, 2);
}

// Marque comme vues toutes les réussites (la célébration ne revient pas)
async function markSeen(clientId) {
  await db.query('UPDATE client_achievements SET seen_at = now() WHERE client_id = $1 AND seen_at IS NULL', [clientId]);
}

module.exports = { evaluate, markSeen, BADGES, STAGES, bestWeekRun, bestDayRun };
