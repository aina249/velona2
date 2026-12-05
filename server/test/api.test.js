'use strict';
// Tests de bout en bout de l'API (serveur lancé sur BASE, base avec données de démonstration).
// Lancement conseillé : npm test (test/run-local.js prépare une base de test et un serveur dédiés).
// Lancement direct contre un serveur déjà démarré : BASE=http://localhost:3000 node test/api.test.js
//
// Les tests ne passent que par l'API, sauf un (réinitialisation du mot de passe, dont le jeton n'existe
// que dans l'e-mail) qui écrit en base : il n'est lancé que si TEST_DATABASE_URL est défini, jamais
// sur la base de travail de server/.env.
const assert = require('assert');
const { readEnvFile } = require('./env');
const BASE = process.env.BASE || 'http://localhost:3000';
const fileEnv = readEnvFile();
const envOf = (k, fallback) => process.env[k] || fileEnv[k] || fallback;
// Comptes créés par le seed (mêmes variables que src/seed.js)
const ADMIN = { email: envOf('ADMIN_EMAIL', 'annick@velona.test'), password: envOf('ADMIN_PASSWORD', 'Annick-Velona-2026') };
const KITCHEN = { email: envOf('KITCHEN_EMAIL', 'cuisine@velona.test'), password: envOf('KITCHEN_PASSWORD', 'Cuisine-Velona-2026') };
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || '';

function agent() {
  let cookie = '';
  const call = async function (method, path, body) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Velona': '1', cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
  call.cookie = () => cookie; // pour ouvrir un flux d'événements avec la même session
  return call;
}

const results = [];
class Skip extends Error {}
async function test(name, fn) {
  try { await fn(); results.push(['OK', name]); } catch (e) { results.push([e instanceof Skip ? 'IGNORÉ' : 'ÉCHEC', name, e.message]); }
}

(async () => {
  const anon = agent();
  const client = agent();
  const admin = agent();
  const kitchen = agent();
  const email = `test${Date.now()}@velona.test`;
  let testId, testToken, clientId, invoiceId, slot, visioId, photoName;

  await test('CSRF : requête sans en-tête refusée', async () => {
    const r = await fetch(BASE + '/api/auth/login', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    assert.strictEqual(r.status, 403);
  });
  await test('Test de vitalité public', async () => {
    const r = await anon('POST', '/api/public/vitality', { answers: [3, 2, 2, 1, 1, 0, 2, 3, 1, 2, 2, 1] });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.data.score, 56); testId = r.data.id; testToken = r.data.token;
    assert.ok(testToken && testToken.length >= 20, 'jeton secret remis au visiteur');
  });
  await test('Test de vitalité : contact seulement avec le jeton du test', async () => {
    assert.strictEqual((await anon('POST', `/api/public/vitality/${testId}/contact`, { first_name: 'Pirate', contact: 'x' })).status, 400, 'sans jeton');
    assert.strictEqual((await anon('POST', `/api/public/vitality/${testId}/contact`, { first_name: 'Pirate', contact: 'x', token: 'faux-jeton-de-test-0000000' })).status, 404, 'mauvais jeton');
    assert.strictEqual((await anon('POST', `/api/public/vitality/${testId}/contact`, { first_name: 'Test', contact: '034 00 000 00', token: testToken })).status, 200);
  });
  await test('Test de vitalité : réponses invalides refusées', async () => {
    const r = await anon('POST', '/api/public/vitality', { answers: [9] });
    assert.strictEqual(r.status, 400);
  });
  await test('Inscription sans consentement refusée', async () => {
    const r = await client('POST', '/api/auth/register', { first_name: 'Test', last_name: 'Client', email, phone: '+261', password: 'motdepasse123' });
    assert.strictEqual(r.status, 400);
  });
  await test('Inscription', async () => {
    const r = await client('POST', '/api/auth/register', { first_name: 'Test', last_name: 'Client', email, phone: '+261 34 11 111 11', password: 'motdepasse123', consent: true, test_id: testId, test_token: testToken });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); clientId = r.data.user.id;
  });
  await test('Inscription en double refusée', async () => {
    const r = await anon('POST', '/api/auth/register', { first_name: 'X', last_name: 'Y', email, phone: '1', password: 'motdepasse123', consent: true });
    assert.strictEqual(r.status, 409);
  });
  await test('Session client', async () => {
    const r = await client('GET', '/api/auth/me'); assert.strictEqual(r.data.user.role, 'client');
  });
  await test('Client : accès cockpit interdit', async () => {
    const r = await client('GET', '/api/admin/dashboard'); assert.strictEqual(r.status, 403);
  });
  await test('Anonyme : espace client interdit', async () => {
    const r = await anon('GET', '/api/me/dashboard'); assert.strictEqual(r.status, 401);
  });
  await test('Fiche de renseignements client', async () => {
    let r = await client('PUT', '/api/me/profile', { quartier: 'Ivandry', conditions: ['diabete'], habits: { breakfast: 'Pain, café', breakfast_time: '07:00' }, allergies: 'Arachides' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    r = await client('GET', '/api/me/profile'); assert.deepStrictEqual(r.data.profile.conditions, ['diabete']); assert.strictEqual(r.data.profile.habits.breakfast, 'Pain, café');
  });
  await test('Check-in avec photo', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const r = await client('POST', '/api/me/checkins', { weight: '72,4', waist: 85, energy: 4, sleep: 'bon', note: 'Bonne semaine', photo: png });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.weight, 72.4); assert.ok(r.data.photo);
    photoName = r.data.photo;
    const f = await client('GET', '/api/files/' + r.data.photo); assert.strictEqual(f.status, 200);
    const other = await anon('GET', '/api/files/' + r.data.photo); assert.strictEqual(other.status, 401);
  });
  await test('Check-in : faux fichier image refusé', async () => {
    const r = await client('POST', '/api/me/checkins', { weight: 72, photo: 'data:image/png;base64,' + Buffer.from('<script>').toString('base64') });
    assert.strictEqual(r.status, 400);
  });
  await test('Créneaux et réservation', async () => {
    const r = await client('GET', '/api/me/appointments'); assert.ok(r.data.slots.length > 0); slot = r.data.slots[0];
    const b = await client('POST', '/api/me/appointments', { starts_at: slot.starts_at, format: 'visio', kind: 'bilan' });
    assert.strictEqual(b.status, 200, JSON.stringify(b.data)); visioId = b.data.id;
    assert.strictEqual(b.data.video_room, null, 'salle créée seulement à la première ouverture');
    const again = await client('POST', '/api/me/appointments', { starts_at: slot.starts_at, format: 'visio' });
    assert.strictEqual(again.status, 409);
  });
  await test('Report de rendez-vous : nouvel horaire, ancien créneau libéré, limite de reports', async () => {
    let list = await client('GET', '/api/me/appointments');
    const free = list.data.slots;
    assert.ok(free.length >= 4, 'au moins 4 créneaux libres pour ce test');
    const b = await client('POST', '/api/me/appointments', { starts_at: free[0].starts_at, format: 'cabinet', kind: 'suivi' });
    assert.strictEqual(b.status, 200, JSON.stringify(b.data));
    const id = b.data.id;
    const max = list.data.rules.max_reschedules;
    list = await client('GET', '/api/me/appointments');
    const mine = list.data.appointments.find((a) => a.id === id);
    assert.strictEqual(mine.can_reschedule, max > 0); assert.strictEqual(mine.reschedules_left, max);
    const taken = await client('POST', `/api/me/appointments/${id}/reschedule`, { starts_at: slot.starts_at });
    assert.strictEqual(taken.status, 409, 'créneau déjà pris refusé');
    const anonR = await anon('POST', `/api/me/appointments/${id}/reschedule`, { starts_at: free[1].starts_at });
    assert.strictEqual(anonR.status, 401);
    for (let i = 1; i <= max; i++) {
      const r = await client('POST', `/api/me/appointments/${id}/reschedule`, { starts_at: free[i].starts_at, format: 'visio' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(new Date(r.data.starts_at).toISOString(), free[i].starts_at); assert.strictEqual(r.data.format, 'visio');
      assert.strictEqual(r.data.reschedule_count, i); assert.strictEqual(r.data.reminder_sent, false); assert.strictEqual(r.data.video_room, null);
    }
    const over = await client('POST', `/api/me/appointments/${id}/reschedule`, { starts_at: free[0].starts_at });
    assert.strictEqual(over.status, 400, 'au-delà de la limite : écrire à Annick');
    list = await client('GET', '/api/me/appointments');
    assert.ok(list.data.slots.some((s) => s.starts_at === free[0].starts_at), 'premier créneau de nouveau libre');
    // Fichier agenda : bon horaire, numéro de séquence = nombre de reports (remplace l'ancien événement)
    const ics = await fetch(`${BASE}/api/me/appointments/${id}/calendar.ics`, { headers: { cookie: client.cookie() } });
    assert.strictEqual(ics.status, 200); assert.match(ics.headers.get('content-type'), /text\/calendar/);
    const body = await ics.text();
    assert.ok(body.includes('BEGIN:VEVENT') && body.includes(`SEQUENCE:${max}`) && body.includes('\r\n'));
    assert.ok(body.includes(`DTSTART:${free[max].starts_at.replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`), 'horaire reporté dans le fichier');
    assert.ok(body.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lignes de 75 octets au plus');
    const icsAnon = await fetch(`${BASE}/api/me/appointments/${id}/calendar.ics`); assert.strictEqual(icsAnon.status, 401);
    const c = await client('POST', `/api/me/appointments/${id}/cancel`); assert.strictEqual(c.status, 200);
  });
  await test('Réservations : nombre limité de rendez-vous à venir, date invalide refusée proprement', async () => {
    const list = await client('GET', '/api/me/appointments');
    const max = list.data.rules.max_upcoming;
    const free = list.data.slots;
    const booked = [];
    let upcoming = list.data.appointments.filter((a) => a.status === 'confirme' && new Date(a.starts_at) > new Date()).length;
    for (let i = 0; upcoming < max; i++, upcoming++) {
      const b = await client('POST', '/api/me/appointments', { starts_at: free[i].starts_at, format: 'cabinet', kind: 'suivi' });
      assert.strictEqual(b.status, 200, JSON.stringify(b.data)); booked.push(b.data.id);
    }
    const over = await client('POST', '/api/me/appointments', { starts_at: free[booked.length].starts_at, format: 'cabinet' });
    assert.strictEqual(over.status, 400, 'au-delà de la limite : refusé');
    for (const id of booked) assert.strictEqual((await client('POST', `/api/me/appointments/${id}/cancel`)).status, 200);
    const bad = await client('POST', '/api/me/appointments', { starts_at: 'n’importe quoi', format: 'cabinet' });
    assert.strictEqual(bad.status, 400, 'date invalide : erreur 400, pas 500');
    const badMove = await client('POST', `/api/me/appointments/${visioId}/reschedule`, { starts_at: '2026-99-99' });
    assert.strictEqual(badMove.status, 400);
    assert.strictEqual((await fetch(BASE + '/%E0%A4%A')).status, 404, 'URL mal encodée : 404, pas 500');
    assert.strictEqual((await client('GET', '/api/me/appointments/%E0%A4%A/calendar.ics')).status, 404);
  });
  await test('Visio : salle fermée avant l’heure, accès réservé au client', async () => {
    const r = await client('GET', `/api/me/appointments/${visioId}/video`);
    assert.strictEqual(r.status, 425, JSON.stringify(r.data)); assert.ok(r.data.details.opens_at);
    const anonR = await anon('GET', `/api/me/appointments/${visioId}/video`); assert.strictEqual(anonR.status, 401);
    const list = await client('GET', '/api/me/appointments');
    assert.ok(list.data.appointments.every((a) => !('video_url' in a)), 'pas d’adresse de salle dans la liste');
    const h = await fetch(BASE + '/api/health'); assert.match(h.headers.get('content-security-policy'), /frame-src /);
  });
  await test('Abonnement repas', async () => {
    const half = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi', 'jeudi'], address: 'Lot test', quartier: 'Ivandry', delivery_lat: -18.87 });
    assert.strictEqual(half.status, 400, 'latitude sans longitude refusée');
    const out = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi', 'jeudi'], address: 'Lot test', quartier: 'Ivandry', delivery_lat: 200, delivery_lng: 47.5 });
    assert.strictEqual(out.status, 400, 'latitude hors limites refusée');
    const r = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi', 'jeudi'], address: 'Lot test', quartier: 'Ivandry', delivery_lat: -18.8792, delivery_lng: 47.5079 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.delivery_lat, -18.8792); assert.strictEqual(r.data.delivery_lng, 47.5079);
    assert.strictEqual(r.data.status, 'demande', 'une nouvelle formule attend la validation d’Annick');
    const pause = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi', 'jeudi'], address: 'Lot test', quartier: 'Ivandry', status: 'pause' });
    assert.strictEqual(pause.status, 400, 'pas de pause sur une formule non validée');
    const again = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi', 'jeudi'], address: 'Lot test', quartier: 'Ivandry', delivery_lat: -18.8792, delivery_lng: 47.5079, status: 'actif' });
    assert.strictEqual(again.data.status, 'demande', 'le client ne peut pas s’activer lui-même');
  });
  await test('Parcours de démarrage : étapes suivies par le serveur', async () => {
    const fresh = agent();
    await fresh('POST', '/api/auth/register', { first_name: 'Nouveau', last_name: 'Client', email: `nouveau${Date.now()}@velona.test`, phone: '1', password: 'motdepasse123', consent: true });
    const start = (await fresh('GET', '/api/me/dashboard')).data.onboarding;
    assert.deepStrictEqual([start.profile, start.booked, start.checkin, start.journal], [false, false, false, false], 'tout est à faire');
    assert.ok(start.push === null || start.push === false, 'notifications : non activées (ou non configurées)');
    // Le client de test a déjà réservé et fait un check-in
    let o = (await client('GET', '/api/me/dashboard')).data.onboarding;
    assert.strictEqual(o.booked, true); assert.strictEqual(o.checkin, true); assert.strictEqual(o.profile, false, 'fiche encore incomplète');
    await client('PUT', '/api/me/profile', { birth_date: '1990-05-12', activity_level: 'sedentaire', reason: 'Retrouver de l’énergie' });
    o = (await client('GET', '/api/me/dashboard')).data.onboarding;
    assert.strictEqual(o.profile, true, 'fiche complétée');
  });
  await test('Message client + réponse automatique', async () => {
    const r = await client('POST', '/api/me/messages', { body: 'Bonjour Annick' }); assert.strictEqual(r.status, 200);
    const l = await client('GET', '/api/me/messages'); assert.strictEqual(l.data.messages.length, 2); assert.ok(l.data.messages[1].automatic);
  });
  await test('Connexion admin (mauvais mot de passe refusé)', async () => {
    const bad = await admin('POST', '/api/auth/login', { email: ADMIN.email, password: 'faux-mot-de-passe' }); assert.strictEqual(bad.status, 401);
    const r = await admin('POST', '/api/auth/login', ADMIN); assert.strictEqual(r.status, 200);
  });
  await test('Tableau de bord du cockpit', async () => {
    const r = await admin('GET', '/api/admin/dashboard');
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.ok(r.data.kpis.active_clients >= 5); assert.strictEqual(r.data.revenue.length, 6);
    assert.ok(r.data.alerts.some((a) => a.type === 'silence'), 'alerte silence attendue');
    assert.ok(r.data.alerts.some((a) => a.type === 'glycemie'), 'alerte glycémie attendue');
    assert.ok(r.data.alerts.some((a) => a.type === 'repas' && a.client_id === clientId), 'demande de formule repas signalée');
  });
  await test('Formule repas : validée par Annick, le client est prévenu', async () => {
    const forbidden = await client('POST', `/api/admin/clients/${clientId}/subscription/approve`); assert.strictEqual(forbidden.status, 403);
    const r = await admin('POST', `/api/admin/clients/${clientId}/subscription/approve`); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.status, 'actif');
    const twice = await admin('POST', `/api/admin/clients/${clientId}/subscription/approve`); assert.strictEqual(twice.status, 400, 'plus rien à valider');
    const m = await client('GET', '/api/me/messages'); assert.ok(m.data.messages.some((x) => /formule .* est validée/.test(x.body)), 'message de validation');
    const pause = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi', 'jeudi'], address: 'Lot test', quartier: 'Ivandry', delivery_lat: -18.8792, delivery_lng: 47.5079, status: 'pause' });
    assert.strictEqual(pause.data.status, 'pause');
    const back = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi', 'jeudi'], address: 'Lot test', quartier: 'Ivandry', delivery_lat: -18.8792, delivery_lng: 47.5079, status: 'actif' });
    assert.strictEqual(back.data.status, 'actif', 'reprise libre de la même formule validée');
  });
  await test('Agenda d’Annick : rendez-vous créé puis annulé, le client est prévenu', async () => {
    const date = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10); // hors des créneaux proposés en ligne
    const a = await admin('POST', '/api/admin/appointments', { client_id: clientId, date, time: '07:15', format: 'cabinet', kind: 'suivi' });
    assert.strictEqual(a.status, 200, JSON.stringify(a.data));
    let m = await client('GET', '/api/me/messages'); assert.ok(m.data.messages.some((x) => x.body.startsWith('Je vous ai réservé un rendez-vous')), 'message de création');
    const c = await admin('PUT', `/api/admin/appointments/${a.data.id}`, { status: 'annule' }); assert.strictEqual(c.data.status, 'annule');
    m = await client('GET', '/api/me/messages'); assert.ok(m.data.messages.some((x) => x.body.startsWith('Je suis désolée, je dois annuler')), 'message d’annulation');
  });
  await test('Visio côté cockpit : même fenêtre d’ouverture, rendez-vous inconnu refusé', async () => {
    const r = await admin('GET', `/api/admin/appointments/${visioId}/video`); assert.strictEqual(r.status, 425, JSON.stringify(r.data));
    const none = await admin('GET', '/api/admin/appointments/999999/video'); assert.strictEqual(none.status, 404);
    const otherClient = await anon('GET', `/api/admin/appointments/${visioId}/video`); assert.strictEqual(otherClient.status, 401);
  });
  await test('Liste et dossier client', async () => {
    const l = await admin('GET', '/api/admin/clients?q=' + encodeURIComponent(email)); assert.strictEqual(l.data.clients.length, 1);
    const d = await admin('GET', '/api/admin/clients/' + clientId); assert.strictEqual(d.data.profile.allergies, 'Arachides'); assert.strictEqual(d.data.tests.length, 1);
  });
  await test('Consultation (fiche praticien)', async () => {
    const r = await admin('POST', `/api/admin/clients/${clientId}/consultations`, { weight: 73, height: 165, waist: 86, hip: 100, bp: '12/8', glucose: '1,05 g/L', conclusion: 'Programme 90 jours', program_prescribed: 'Programme 90 jours', meals_prescribed: 'Non', peds: {} });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const u = await admin('PUT', '/api/admin/consultations/' + r.data.id, { observations: 'RAS' }); assert.strictEqual(u.data.observations, 'RAS');
  });
  await test('Programme + facture', async () => {
    const r = await admin('POST', `/api/admin/clients/${clientId}/programs`, { kind: '90', goal_label: '-6 kg en 90 jours', start_value: 73, target_value: 67, invoice_amount: 450000 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.match(r.data.invoice.number, /^VEL-\d{4}-\d{4}$/); invoiceId = r.data.invoice.id;
    const d = await client('GET', '/api/me/dashboard'); assert.strictEqual(d.data.progress.current, 72.4); assert.ok(d.data.progress.pct > 0);
  });
  await test('Paiement déclaré puis confirmé', async () => {
    const r = await client('POST', `/api/me/invoices/${invoiceId}/declare`, { method: 'mvola', ref: 'MV123' }); assert.strictEqual(r.data.status, 'declaree');
    const twice = await client('POST', `/api/me/invoices/${invoiceId}/declare`, { method: 'mvola', ref: 'MV123' }); assert.strictEqual(twice.status, 400);
    const c = await admin('POST', `/api/admin/invoices/${invoiceId}/confirm`, {}); assert.strictEqual(c.data.status, 'payee');
    // Le client reçoit un e-mail « Paiement reçu » (journalisé même sans serveur SMTP)
    let sent = false;
    for (let i = 0; i < 10 && !sent; i++) {
      const e = await admin('GET', '/api/admin/emails');
      sent = e.data.emails.some((x) => x.to_addr === email && x.subject.startsWith('Paiement reçu'));
      if (!sent) await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(sent, 'e-mail de confirmation de paiement');
  });
  await test('Menu de la semaine (cockpit → client)', async () => {
    const meals = (await admin('GET', '/api/admin/meals')).data.meals;
    const lunch = meals.find((m) => m.meal_type === 'dejeuner'); const dinner = meals.find((m) => m.meal_type === 'diner');
    const week = (await client('GET', '/api/me/next-weeks')).data.weeks[1];
    const items = [];
    for (let d = 0; d < 7; d++) { items.push({ day: d, slot: 'dejeuner', meal_id: lunch.id }); items.push({ day: d, slot: 'diner', meal_id: dinner.id }); }
    const r = await admin('PUT', `/api/admin/clients/${clientId}/menu`, { week_start: week, items }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const m = await client('GET', '/api/me/menu?week=' + week); assert.strictEqual(m.data.items.length, 14); assert.strictEqual(m.data.items[0].meal.name, lunch.name);
  });
  await test('Bibliothèque de repas : création', async () => {
    const r = await admin('POST', '/api/admin/meals', { name: 'Test plat', meal_type: 'diner', ingredients: [{ name: 'riz', qty: 70, unit: 'g' }] });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.ingredients[0].qty, 70);
  });
  let mealPhoto;
  await test('Bibliothèque de repas : photo du plat', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const r = await admin('POST', '/api/admin/meals', { name: 'Plat en photo', meal_type: 'diner', photo: png });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.match(r.data.photo, /^[a-f0-9]{32}\.png$/);
    mealPhoto = r.data.photo;
    const keep = await admin('PUT', `/api/admin/meals/${r.data.id}`, { name: 'Plat en photo', meal_type: 'diner' });
    assert.strictEqual(keep.data.photo, mealPhoto, 'sans champ photo, la photo est conservée');
    assert.strictEqual((await client('GET', '/api/files/' + mealPhoto)).status, 200, 'le client voit la photo du plat');
    const bad = await admin('PUT', `/api/admin/meals/${r.data.id}`, { name: 'Plat en photo', meal_type: 'diner', photo: 'data:image/png;base64,' + Buffer.from('<script>').toString('base64') });
    assert.strictEqual(bad.status, 400, 'fichier qui n\'est pas une image refusé');
    const removed = await admin('PUT', `/api/admin/meals/${r.data.id}`, { name: 'Plat en photo', meal_type: 'diner', photo: null });
    assert.strictEqual(removed.data.photo, null, 'photo retirée');
    mealPhoto = (await admin('PUT', `/api/admin/meals/${r.data.id}`, { name: 'Plat en photo', meal_type: 'diner', photo: png })).data.photo;
  });
  await test('Cuisine : génération, production, courses', async () => {
    const k = await kitchen('POST', '/api/auth/login', KITCHEN); assert.strictEqual(k.status, 200);
    const photo = await kitchen('GET', '/api/files/' + photoName); assert.strictEqual(photo.status, 403, 'photos de santé inaccessibles à la cuisine');
    assert.strictEqual((await admin('GET', '/api/files/' + photoName)).status, 200, 'Annick voit la photo');
    assert.strictEqual((await kitchen('GET', '/api/files/' + mealPhoto)).status, 200, 'la cuisine voit la photo des plats');
    const week = (await client('GET', '/api/me/next-weeks')).data.weeks[1];
    const g = await kitchen('POST', '/api/kitchen/generate', { week_start: week }); assert.strictEqual(g.status, 200, JSON.stringify(g.data));
    const o = await kitchen('GET', `/api/kitchen/orders?from=${week}&to=${week}`);
    const mine = o.data.orders.find((x) => x.client_id === clientId);
    assert.ok(mine, 'commande du lundi attendue'); assert.strictEqual(mine.items.length, 6, 'lundi→mercredi : 3 jours × 2 repas');
    assert.strictEqual(mine.allergies, 'Arachides');
    const s = await kitchen('GET', `/api/kitchen/shopping?from=${week}&to=${week}`); assert.ok(s.data.ingredients.length > 0);
    const inc = await kitchen('PUT', '/api/kitchen/orders/' + mine.id, { status: 'incident' }); assert.strictEqual(inc.status, 400);
    const ok = await kitchen('PUT', '/api/kitchen/orders/' + mine.id, { status: 'pret' }); assert.strictEqual(ok.data.status, 'pret');
    const road = await kitchen('POST', '/api/kitchen/orders/bulk', { status: 'en_livraison', date: week }); assert.ok(road.data.updated >= 1, 'départ en livraison groupé');
    const forbidden = await kitchen('GET', '/api/admin/clients'); assert.strictEqual(forbidden.status, 403);
  });
  await test('Sauter une livraison : retirée de la production, rétablie, délai respecté', async () => {
    const next = (await client('GET', '/api/me/next-weeks')).data.weeks[2];
    await kitchen('POST', '/api/kitchen/generate', { week_start: next });
    let meals = await client('GET', '/api/me/meals');
    const o = meals.data.orders.find((x) => x.can_skip);
    assert.ok(o, 'une livraison modifiable attendue la semaine prochaine');
    const s = await client('POST', `/api/me/meals/orders/${o.id}/skip`);
    assert.strictEqual(s.status, 200, JSON.stringify(s.data)); assert.strictEqual(s.data.status, 'saute'); assert.ok(s.data.can_restore);
    assert.strictEqual((await client('POST', `/api/me/meals/orders/${o.id}/skip`)).status, 400, 'déjà sautée');
    const k = await kitchen('GET', `/api/kitchen/orders?from=${o.delivery_date}&to=${o.delivery_date}`);
    assert.ok(!k.data.orders.some((x) => x.id === o.id), 'absente de la production');
    assert.ok(k.data.skipped.some((x) => x.id === o.id), 'signalée à la cuisine');
    assert.strictEqual((await kitchen('PUT', '/api/kitchen/orders/' + o.id, { status: 'pret' })).status, 404, 'la cuisine ne la prépare pas');
    const again = await kitchen('POST', '/api/kitchen/generate', { week_start: next }); assert.strictEqual(again.status, 200);
    meals = await client('GET', '/api/me/meals'); assert.strictEqual(meals.data.orders.find((x) => x.id === o.id).status, 'saute', 'une nouvelle génération ne la rétablit pas');
    const back = await client('POST', `/api/me/meals/orders/${o.id}/restore`); assert.strictEqual(back.data.status, 'a_preparer');
    assert.strictEqual((await anon('POST', `/api/me/meals/orders/${o.id}/skip`)).status, 401);
    const late = meals.data.orders.find((x) => !x.can_skip && x.status !== 'saute');
    if (late) assert.strictEqual((await client('POST', `/api/me/meals/orders/${late.id}/skip`)).status, 400, 'hors délai ou déjà partie');
  });
  await test('Journal des repas : photo ou description, conseil d’Annick, photos privées', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const today = (await client('GET', '/api/me/meal-logs')).data.to;
    const plus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    assert.strictEqual((await client('POST', '/api/me/meal-logs', { slot: 'dejeuner' })).status, 400, 'ni photo ni description');
    assert.strictEqual((await client('POST', '/api/me/meal-logs', { slot: 'dejeuner', note: 'x', eaten_on: plus(today, 1) })).status, 400, 'jour futur');
    assert.strictEqual((await client('POST', '/api/me/meal-logs', { slot: 'dejeuner', note: 'x', eaten_on: plus(today, -10) })).status, 400, 'trop ancien');
    const r = await client('POST', '/api/me/meal-logs', { slot: 'dejeuner', note: 'Riz, brèdes, poulet', photo: png });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.ok(r.data.photo); assert.strictEqual(r.data.eaten_on, today);
    await client('POST', '/api/me/meal-logs', { slot: 'diner', note: 'Soupe', eaten_on: plus(today, -1) });
    const list = await client('GET', '/api/me/meal-logs'); assert.ok(list.data.logs.length >= 2);
    assert.strictEqual((await client('GET', '/api/files/' + r.data.photo)).status, 200, 'le client voit sa photo');
    assert.strictEqual((await kitchen('GET', '/api/files/' + r.data.photo)).status, 403, 'pas la cuisine');
    let d = await admin('GET', '/api/admin/clients/' + clientId); assert.ok(d.data.journal.unseen >= 2, 'nouveaux repas signalés');
    const a = await admin('GET', `/api/admin/clients/${clientId}/meal-logs`); assert.ok(a.data.logs.some((l) => l.id === r.data.id));
    d = await admin('GET', '/api/admin/clients/' + clientId); assert.strictEqual(d.data.journal.unseen, 0, 'vus après consultation');
    const c = await admin('POST', `/api/admin/meal-logs/${r.data.id}/comment`, { comment: 'Parfait, ajoutez un fruit.' }); assert.ok(c.data.commented_at);
    assert.ok((await client('GET', '/api/me/meal-logs')).data.logs.some((l) => l.comment === 'Parfait, ajoutez un fruit.'), 'conseil visible par le client');
    assert.strictEqual((await client('POST', `/api/admin/meal-logs/${r.data.id}/comment`, { comment: 'pirate' })).status, 403);
    const other = agent();
    await other('POST', '/api/auth/register', { first_name: 'Curieux', last_name: 'Test', email: `curieux${Date.now()}@velona.test`, phone: '1', password: 'motdepasse123', consent: true });
    assert.strictEqual((await other('GET', '/api/files/' + r.data.photo)).status, 404, 'photo invisible pour un autre client');
    assert.strictEqual((await other('DELETE', `/api/me/meal-logs/${r.data.id}`)).status, 404, 'pas de suppression chez un autre');
    const soup = (await client('GET', '/api/me/meal-logs')).data.logs.find((l) => l.note === 'Soupe');
    assert.strictEqual((await client('DELETE', `/api/me/meal-logs/${soup.id}`)).status, 200);
    assert.ok(!(await client('GET', '/api/me/meal-logs')).data.logs.some((l) => l.id === soup.id));
  });
  await test('Revue de check-in envoyée en message', async () => {
    const list = await admin('GET', '/api/admin/checkins?unreviewed=1');
    const c = list.data.checkins.find((x) => x.client_id === clientId);
    const r = await admin('POST', `/api/admin/checkins/${c.id}/review`, { note: 'Très bien, continuez !' }); assert.ok(r.data.reviewed_at);
    const m = await client('GET', '/api/me/messages'); assert.ok(m.data.messages.some((x) => x.body === 'Très bien, continuez !'));
  });
  await test('Accueil : accompagnement calculé à partir des données réelles', async () => {
    const d = (await client('GET', '/api/me/dashboard')).data;
    const c = d.coaching;
    assert.ok(c, 'bloc coaching présent');
    assert.strictEqual(c.annick.body, 'Très bien, continuez !', 'dernier mot d’Annick');
    assert.ok(c.streak.weeks >= 1 && c.streak.this_week_done, 'série : check-in fait cette semaine');
    assert.deepStrictEqual(c.program_week, { current: 1, total: 12 }, 'semaine du programme 90 jours : 12 check-ins');
    assert.strictEqual(c.today.has_menu, true, 'menu de la semaine composé par Annick');
    assert.deepStrictEqual(c.today.items.map((i) => i.slot), ['dejeuner', 'diner'], 'repas du jour dans l’ordre');
    assert.ok(Array.isArray(c.todo) && c.todo.every((t) => t.title && t.to), 'tâches avec lien');
    assert.ok(c.recos.length <= 3 && c.recos.every((r) => r.why && r.title && r.to), 'recommandations expliquées');
    assert.strictEqual(typeof c.kpis.journal_7d.n, 'number');
    const fresh = agent();
    await fresh('POST', '/api/auth/register', { first_name: 'Vide', last_name: 'Test', email: `vide${Date.now()}@velona.test`, phone: '1', password: 'motdepasse123', consent: true });
    const e = (await fresh('GET', '/api/me/dashboard')).data.coaching;
    assert.strictEqual(e.annick, null); assert.strictEqual(e.streak.weeks, 0); assert.strictEqual(e.today.has_menu, false); assert.strictEqual(e.program_week, null);
    assert.ok(e.todo.some((t) => t.kind === 'checkin'), 'nouveau client : check-in à faire');
    assert.ok(e.recos.some((r) => r.to === '/app/journal'), 'nouveau client : journal suggéré');
  });
  await test('Habitudes : suggérées par le test, 3 au plus, cochées sur les 7 derniers jours', async () => {
    let h = (await client('GET', '/api/me/habits')).data;
    assert.strictEqual(h.max, 3);
    const sugg = h.catalogue.filter((x) => x.why);
    assert.ok(sugg.length >= 1 && sugg.length <= 3, 'suggestions issues du test de vitalité');
    assert.ok(sugg.some((x) => x.code === 'sucre'), 'axe le plus faible du test (boissons sucrées)');
    assert.strictEqual((await client('PUT', '/api/me/habits', { codes: ['eau', 'legumes', 'marche', 'sucre'] })).status, 400, '4 habitudes refusées');
    assert.strictEqual((await client('PUT', '/api/me/habits', { codes: ['inconnue'] })).status, 400);
    assert.strictEqual((await client('PUT', '/api/me/habits', { codes: ['eau', 'legumes'] })).status, 200);
    h = (await client('GET', '/api/me/habits')).data;
    assert.deepStrictEqual(h.habits.map((x) => x.code), ['eau', 'legumes']);
    const eau = h.habits[0];
    const plus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    assert.strictEqual((await client('POST', `/api/me/habits/${eau.id}/log`, { day: h.today })).status, 200);
    assert.strictEqual((await client('POST', `/api/me/habits/${eau.id}/log`, { day: h.today })).status, 200, 'cocher deux fois : sans doublon');
    assert.strictEqual((await client('POST', `/api/me/habits/${eau.id}/log`, { day: plus(h.today, 1) })).status, 400, 'jour futur');
    assert.strictEqual((await client('POST', `/api/me/habits/${eau.id}/log`, { day: plus(h.today, -10) })).status, 400, 'trop ancien');
    assert.strictEqual((await anon('POST', `/api/me/habits/${eau.id}/log`, { day: h.today })).status, 401);
    assert.strictEqual((await admin('POST', `/api/me/habits/${eau.id}/log`, { day: h.today })).status, 403, 'réservé au client');
    h = (await client('GET', '/api/me/habits')).data;
    assert.strictEqual(h.habits[0].count, 1); assert.ok(h.habits[0].days.find((d) => d.day === h.today).done);
    await client('POST', `/api/me/habits/${eau.id}/log`, { day: h.today, done: false });
    assert.strictEqual((await client('GET', '/api/me/habits')).data.habits[0].count, 0, 'décochée');
    await client('POST', `/api/me/habits/${eau.id}/log`, { day: h.today });
    // Changer de sélection garde l'historique : l'habitude revient avec ses jours cochés
    await client('PUT', '/api/me/habits', { codes: ['legumes'] });
    await client('PUT', '/api/me/habits', { codes: ['legumes', 'eau'] });
    const back = (await client('GET', '/api/me/habits')).data.habits.find((x) => x.code === 'eau');
    assert.strictEqual(back.count, 1, 'historique conservé');
    const ck = (await client('GET', '/api/me/checkins')).data;
    assert.ok(ck.streak && typeof ck.streak.weeks === 'number' && ck.checkins.every((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.local_date)), 'série et dates locales pour la progression');
  });
  await test('Fiches conseils : brouillons invisibles, publication, lecture par le client', async () => {
    const all = (await admin('GET', '/api/admin/tips')).data.tips;
    assert.ok(all.length >= 3, 'fiches de départ présentes');
    // Fiche de test, en brouillon : le test ne dépend pas de l'état laissé par un passage précédent
    const draft = (await admin('POST', '/api/admin/tips', { title: 'Fiche de test', summary: 'Résumé', body: 'Premier paragraphe assez long pour la lecture.\n\nSecond paragraphe <script>alert(1)</script>', category: 'recettes' })).data;
    assert.strictEqual(draft.published, false);
    assert.ok(!(await client('GET', '/api/me/tips')).data.tips.some((t) => t.id === draft.id), 'brouillon invisible');
    assert.strictEqual((await client('GET', `/api/me/tips/${draft.id}`)).status, 404, 'brouillon introuvable côté client');
    assert.strictEqual((await client('POST', '/api/admin/tips', { title: 'x', body: 'y' })).status, 403);
    assert.strictEqual((await admin('POST', '/api/admin/tips', { title: 'Sans texte' })).status, 400);
    const pub = await admin('PUT', `/api/admin/tips/${draft.id}`, { ...draft, published: true });
    assert.strictEqual(pub.status, 200, JSON.stringify(pub.data)); assert.ok(pub.data.published_at);
    const list = (await client('GET', '/api/me/tips')).data.tips; const item = list.find((t) => t.id === draft.id);
    assert.ok(item, 'fiche publiée visible'); assert.ok(!('body' in item), 'liste légère');
    const one = await client('GET', `/api/me/tips/${draft.id}`); assert.strictEqual(one.data.title, 'Fiche de test'); assert.ok(one.data.body.includes('<script>'), 'texte brut conservé tel quel');
    const again = await admin('PUT', `/api/admin/tips/${draft.id}`, { ...draft, title: 'Fiche de test (corrigée)', published: true });
    assert.strictEqual(again.data.published_at, pub.data.published_at, 'date de première publication conservée');
    assert.strictEqual((await admin('DELETE', `/api/admin/tips/${draft.id}`)).status, 200);
    assert.strictEqual((await client('GET', `/api/me/tips/${draft.id}`)).status, 404, 'fiche supprimée');
  });
  await test('Liste d’attente : inscription, alerte quand un créneau se libère, sortie à la réservation', async () => {
    const waiting = agent(); const booker = agent();
    for (const [a, n] of [[waiting, 'attente'], [booker, 'reserve']]) {
      await a('POST', '/api/auth/register', { first_name: n, last_name: 'Test', email: `${n}${Date.now()}@velona.test`, phone: '1', password: 'motdepasse123', consent: true });
    }
    const j = await waiting('POST', '/api/me/waitlist', { kind: 'suivi', note: 'plutôt le matin' }); assert.strictEqual(j.status, 200, JSON.stringify(j.data));
    assert.strictEqual((await waiting('GET', '/api/me/waitlist')).data.entry.note, 'plutôt le matin');
    const wl = (await admin('GET', '/api/admin/waitlist')).data.waitlist; const me = wl.find((w) => w.first_name === 'attente'); assert.ok(me, 'visible dans le cockpit');
    assert.strictEqual(me.notified_at, null);
    // Un autre client réserve puis annule : le créneau libéré déclenche l'alerte
    const slot = (await booker('GET', '/api/me/appointments')).data.slots.slice(-1)[0];
    const b = await booker('POST', '/api/me/appointments', { starts_at: slot.starts_at, format: 'cabinet' }); assert.strictEqual(b.status, 200, JSON.stringify(b.data));
    assert.strictEqual((await booker('POST', `/api/me/appointments/${b.data.id}/cancel`)).status, 200);
    let notified = null;
    for (let i = 0; i < 20 && !notified; i++) {
      notified = ((await admin('GET', '/api/admin/waitlist')).data.waitlist.find((w) => w.client_id === me.client_id) || {}).notified_at;
      if (!notified) await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(notified, 'client en attente prévenu');
    const e = (await admin('GET', '/api/admin/emails')).data.emails; assert.ok(e.some((x) => x.subject === 'Un créneau de rendez-vous est disponible'), 'e-mail envoyé');
    // Il réserve : il quitte la liste
    const r = await waiting('POST', '/api/me/appointments', { starts_at: slot.starts_at, format: 'cabinet', kind: 'suivi' }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual((await waiting('GET', '/api/me/waitlist')).data.entry, null, 'retiré de la liste après réservation');
    await waiting('POST', `/api/me/appointments/${r.data.id}/cancel`);
  });
  await test('Noter un plat : seulement après livraison, moyenne visible dans le cockpit', async () => {
    const meals = (await client('GET', '/api/me/meals')).data.orders;
    const onRoad = meals.find((o) => o.status === 'en_livraison');
    assert.ok(onRoad, 'livraison en route (test cuisine)');
    const mealId = onRoad.items.find((i) => i.meal_id).meal_id;
    assert.strictEqual((await client('POST', `/api/me/meals/orders/${onRoad.id}/ratings`, { ratings: [{ meal_id: mealId, rating: 5 }] })).status, 400, 'pas avant la livraison');
    await kitchen('PUT', '/api/kitchen/orders/' + onRoad.id, { status: 'livre' });
    const o = (await client('GET', '/api/me/meals')).data.orders.find((x) => x.id === onRoad.id); assert.ok(o.can_rate);
    const before = (await admin('GET', '/api/admin/meals')).data.meals.find((x) => x.id === mealId).ratings;
    assert.strictEqual((await client('POST', `/api/me/meals/orders/${o.id}/ratings`, { ratings: [{ meal_id: mealId, rating: 6 }] })).status, 400, 'note sur 5');
    assert.strictEqual((await client('POST', `/api/me/meals/orders/${o.id}/ratings`, { ratings: [{ meal_id: 999999, rating: 4 }] })).status, 400, 'plat hors livraison');
    const ok = await client('POST', `/api/me/meals/orders/${o.id}/ratings`, { ratings: [{ meal_id: mealId, rating: 4, comment: 'Très bon, un peu salé' }] });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.data)); assert.strictEqual(ok.data.ratings[0].rating, 4);
    await client('POST', `/api/me/meals/orders/${o.id}/ratings`, { ratings: [{ meal_id: mealId, rating: 5 }] }); // modification, pas de doublon
    const m = (await admin('GET', '/api/admin/meals')).data.meals.find((x) => x.id === mealId);
    assert.strictEqual(m.ratings, before + 1, 'un seul avis de plus malgré la modification'); assert.ok(m.avg_rating >= 1 && m.avg_rating <= 5);
    const rev = await admin('GET', `/api/admin/meals/${mealId}/ratings`);
    assert.strictEqual(rev.data.ratings[0].rating, 5, 'avis le plus récent en tête, note modifiée'); assert.strictEqual(rev.data.ratings[0].first_name, 'Test');
    assert.strictEqual((await anon('POST', `/api/me/meals/orders/${o.id}/ratings`, { ratings: [] })).status, 401);
  });
  await test('Mots de passe trop simples refusés', async () => {
    // Même règle à l'inscription, au changement et à la réinitialisation. On la vérifie par le changement de mot de passe
    // (sans limite d'essais) pour ne pas consommer la limite d'inscriptions par adresse utilisée par les autres tests.
    const change = (next) => client('POST', '/api/auth/password', { current: 'nouveau-mdp-456', next });
    for (const weak of ['12345678', 'password123', 'aaaaaaaaaa', 'motdepasse', 'abcdefghij', 'court1']) {
      const r = await change(weak);
      assert.strictEqual(r.status, 400, `« ${weak} » refusé`);
    }
    const local = email.split('@')[0];
    assert.strictEqual((await change(local + '!9')).status, 400, 'reprend l’e-mail');
    assert.strictEqual((await anon('POST', '/api/auth/reset', { token: 'peu-importe', password: 'password123' })).status, 400, 'réinitialisation : même règle');
  });
  await test('Paramètres : valeurs aberrantes refusées', async () => {
    for (const bad of [{ agenda: { slot_minutes: -5 } }, { agenda: { days_ahead: 5000 } }, { prices: { bilan: -1 } }, { delivery: { days: ['lundi', 'funday'] } }, { cabinet: { email: 'pas-un-email' } }]) {
      assert.strictEqual((await admin('PUT', '/api/admin/settings', bad)).status, 400, JSON.stringify(bad));
    }
    const ok = await admin('PUT', '/api/admin/settings', { agenda: { slot_minutes: 60 } }); assert.strictEqual(ok.status, 200);
    assert.ok((await anon('GET', '/api/public/slots')).data.slots.length > 0, 'créneaux toujours calculés');
  });
  await test('Agenda : un rendez-vous ne peut pas en chevaucher un autre', async () => {
    const date = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
    const a = await admin('POST', '/api/admin/appointments', { client_id: clientId, date, time: '06:00', format: 'cabinet', kind: 'suivi' });
    assert.strictEqual(a.status, 200, JSON.stringify(a.data));
    const over = await admin('POST', '/api/admin/appointments', { client_id: clientId, date, time: '06:30', format: 'cabinet', kind: 'suivi' });
    assert.strictEqual(over.status, 409, 'chevauchement refusé à la création');
    const b = await admin('POST', '/api/admin/appointments', { client_id: clientId, date, time: '08:00', format: 'cabinet', kind: 'suivi' });
    assert.strictEqual(b.status, 200);
    assert.strictEqual((await admin('PUT', `/api/admin/appointments/${b.data.id}/reschedule`, { date, time: '06:45' })).status, 409, 'chevauchement refusé au déplacement');
    assert.strictEqual((await admin('PUT', `/api/admin/appointments/${b.data.id}/reschedule`, { date, time: '07:00' })).status, 200, 'juste après : accepté');
    for (const id of [a.data.id, b.data.id]) await admin('PUT', `/api/admin/appointments/${id}`, { status: 'annule' });
  });
  await test('Adresse de livraison changée par Annick : ancien point GPS effacé', async () => {
    const before = (await client('GET', '/api/me/meals')).data.subscription;
    assert.ok(before.delivery_lat !== null, 'point GPS présent au départ');
    const same = await admin('PUT', `/api/admin/clients/${clientId}/subscription`, { ...before, instructions: 'Portail vert' });
    assert.strictEqual(same.data.delivery_lat, before.delivery_lat, 'même adresse : point GPS conservé');
    const moved = await admin('PUT', `/api/admin/clients/${clientId}/subscription`, { ...before, address: 'Lot nouveau 12' });
    assert.strictEqual(moved.data.delivery_lat, null); assert.strictEqual(moved.data.delivery_lng, null);
    const restore = await client('PUT', '/api/me/meals', { formula: before.formula, delivery_days: before.delivery_days, address: before.address, quartier: before.quartier, delivery_lat: before.delivery_lat, delivery_lng: before.delivery_lng, status: before.status === 'pause' ? 'pause' : 'actif' });
    assert.strictEqual(restore.status, 200, JSON.stringify(restore.data));
  });
  await test('Réussites : badges réels, étapes, célébration unique, partage avec Annick', async () => {
    let a = (await client('GET', '/api/me/achievements')).data;
    assert.strictEqual(a.badges.length, 19);
    const got = (code) => a.badges.find((b) => b.code === code);
    for (const code of ['premier_checkin', 'premier_repas', 'premier_avis', 'bilan']) assert.ok(got(code).earned, `${code} obtenu`);
    assert.ok(!got('serie_12').earned && got('serie_12').progress, 'badge à venir avec son avancement');
    const firstCheckin = (await client('GET', '/api/me/checkins')).data.checkins.slice(-1)[0];
    assert.strictEqual(new Date(got('premier_checkin').unlocked_at).toISOString().slice(0, 10), new Date(firstCheckin.created_at).toISOString().slice(0, 10), 'vraie date du premier check-in');
    assert.strictEqual(a.stages[0].state, 'done', 'étape 1 franchie (bilan et premier check-in)');
    assert.ok(a.stages.filter((s) => s.state === 'now').length === 1, 'une seule étape en cours');
    // Deux check-ins réels avec une énergie à 4 : « Énergie retrouvée », jalon célébré une fois
    await client('POST', '/api/me/checkins', { energy: 4 });
    await client('POST', '/api/me/checkins', { energy: 4 });
    a = (await client('GET', '/api/me/achievements')).data;
    assert.ok(got('energie') && a.badges.find((b) => b.code === 'energie').earned, 'énergie retrouvée');
    assert.strictEqual(a.celebrate && a.celebrate.code, 'energie', 'célébration du jalon');
    const dash = (await client('GET', '/api/me/dashboard')).data.coaching.achievements;
    assert.strictEqual(dash.celebrate.code, 'energie'); assert.ok(dash.recent.length >= 1 && dash.recent.length <= 3); assert.ok(dash.earned_count >= 5);
    assert.strictEqual((await client('POST', '/api/me/achievements/serie_12/share')).status, 404, 'pas de partage d’un badge non obtenu');
    assert.strictEqual((await client('POST', '/api/me/achievements/inconnu/share')).status, 404);
    const share = await client('POST', '/api/me/achievements/energie/share'); assert.strictEqual(share.status, 200, JSON.stringify(share.data));
    assert.strictEqual((await client('POST', '/api/me/achievements/energie/share')).data.already, true, 'partagé une seule fois');
    const msgs = (await client('GET', '/api/me/messages')).data.messages;
    assert.ok(msgs.some((m) => m.body === 'J’ai obtenu la réussite « Énergie retrouvée » dans mon espace Vélona.' && m.mine), 'message dans la conversation');
    await client('POST', '/api/me/achievements/seen');
    a = (await client('GET', '/api/me/achievements')).data;
    assert.strictEqual(a.celebrate, null, 'la célébration ne revient pas'); assert.strictEqual(a.unseen_count, 0);
    assert.strictEqual((await anon('GET', '/api/me/achievements')).status, 401);
  });
  await test('Agenda : questions pour Annick et calendrier du mois', async () => {
    const appts = (await client('GET', '/api/me/appointments')).data.appointments;
    const visio = appts.find((a) => a.id === visioId);
    assert.ok(visio && visio.status === 'confirme', 'rendez-vous visio à venir');
    const q = 'Comment garder mon énergie les jours de réunion ?';
    const r = await client('PUT', `/api/me/appointments/${visioId}/note`, { note: q });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.client_note, q);
    assert.strictEqual((await client('PUT', `/api/me/appointments/${visioId}/note`, { note: 'x'.repeat(1001) })).status, 400, 'trop long');
    assert.strictEqual((await anon('PUT', `/api/me/appointments/${visioId}/note`, { note: 'x' })).status, 401);
    const past = appts.find((a) => a.status !== 'confirme');
    if (past) assert.strictEqual((await client('PUT', `/api/me/appointments/${past.id}/note`, { note: 'x' })).status, 400, 'rendez-vous passé ou annulé');
    const seen = (await admin('GET', '/api/admin/appointments?from=2020-01-01&to=2030-12-31')).data.appointments.find((a) => a.id === visioId);
    assert.strictEqual(seen.client_note, q, 'questions visibles dans l’agenda d’Annick');
    // Calendrier du mois du rendez-vous
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Indian/Antananarivo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(visio.starts_at));
    const cal = (await client('GET', `/api/me/calendar?month=${local.slice(0, 7)}`)).data;
    assert.strictEqual(cal.month, local.slice(0, 7)); assert.ok(cal.from <= cal.first && cal.to >= cal.last, 'grille complète du lundi au dimanche');
    assert.ok(cal.days[local] && cal.days[local].appointments.some((a) => a.id === visioId && a.client_note === q), 'rendez-vous du jour');
    // Calendrier du mois en cours : check-in et repas notés aujourd'hui
    const now = (await client('GET', '/api/me/calendar')).data;
    assert.ok(now.days[now.today] && now.days[now.today].checkin, 'check-in du jour');
    assert.ok(now.days[now.today].meals >= 1, 'repas notés du jour');
    assert.strictEqual((await client('GET', '/api/me/calendar?month=nimporte')).data.month, now.month, 'mois invalide : mois en cours');
    assert.strictEqual((await anon('GET', '/api/me/calendar')).status, 401);
  });
  await test('Programme : frise, jalons, objectif, prochaine étape et synthèse du bilan (sans les données privées)', async () => {
    const r = await client('GET', '/api/me/program');
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const d = r.data;
    assert.strictEqual(d.program.kind, '90'); assert.strictEqual(d.program.goal_label, '-6 kg en 90 jours');
    assert.strictEqual(d.timeline.total_days, 90); assert.strictEqual(d.timeline.weeks, 12); assert.strictEqual(d.timeline.week, 1);
    assert.deepStrictEqual(d.timeline.milestones.map((m) => m.key), ['debut', 'mi', 'fin']);
    assert.strictEqual(d.timeline.milestones[2].title, 'Bilan final et plan de maintien', 'jalon promis pour 90 jours');
    assert.ok(d.timeline.milestones[0].done && !d.timeline.milestones[1].done && !d.timeline.milestones[2].done, 'jalons dans le bon état');
    assert.ok(d.progress && typeof d.progress.pct === 'number', 'avancement vers l’objectif');
    assert.ok(d.next_appointment && d.next_appointment.id === visioId, 'prochain rendez-vous');
    assert.ok(Array.isArray(d.recos) && Array.isArray(d.history) && d.stages.length === 4);
    assert.deepStrictEqual(Object.keys(d.synthesis).sort(), ['conclusion', 'consulted_at', 'meals_prescribed', 'program_prescribed'], 'synthèse : 3 champs et la date');
    assert.strictEqual(d.synthesis.conclusion, 'Programme 90 jours', 'conclusion rédigée par Annick');
    assert.strictEqual(d.synthesis.meals_prescribed, null, '« Non » n’est pas affiché comme repas proposés');
    const text = JSON.stringify(d);
    for (const hidden of ['internal_notes', 'assessment', 'observations', 'glucose', 'cholesterol', '12/8']) assert.ok(!text.includes(hidden), `${hidden} reste privé`);
    assert.strictEqual((await anon('GET', '/api/me/program')).status, 401);
    assert.strictEqual((await admin('GET', '/api/me/program')).status, 403);
  });
  await test('Repas : menu avec repères (livré, noté) et liste de courses sans les repas livrés', async () => {
    const week = (await client('GET', '/api/me/next-weeks')).data.weeks[1];
    const m = (await client('GET', `/api/me/menu?week=${week}`)).data;
    assert.ok(Array.isArray(m.delivered) && Array.isArray(m.logged) && m.today, 'repères de la semaine');
    assert.ok(m.delivered.length >= 1, 'repas livrés repérés (commandes générées)');
    const s = (await client('GET', `/api/me/shopping?week=${week}`)).data;
    assert.strictEqual(s.has_menu, true);
    const cooked = m.items.filter((i) => !m.delivered.includes(`${i.day}|${i.slot}`)).length;
    assert.strictEqual(s.meals.length, cooked, 'seuls les repas préparés soi-même');
    assert.strictEqual(s.delivered_count, m.items.length - cooked);
    assert.ok(s.groups.every((g) => g.name && g.items.every((it) => it.name && typeof it.qty === 'number')), 'rayons et quantités');
    const empty = (await client('GET', '/api/me/shopping?week=2020-01-06')).data;
    assert.strictEqual(empty.has_menu, false);
    assert.strictEqual((await anon('GET', '/api/me/shopping')).status, 401);
  });
  await test('Paramètres (prix)', async () => {
    const r = await admin('PUT', '/api/admin/settings', { prices: { bilan: 50000 }, hack: { x: 1 } });
    assert.strictEqual(r.data.prices.bilan, 50000); assert.strictEqual(r.data.hack, undefined);
    const p = await anon('GET', '/api/public/settings'); assert.strictEqual(p.data.prices.bilan, 50000);
    assert.ok(p.data.hours.length > 0 && /^\d\d:\d\d$/.test(p.data.hours[0].start_time), 'horaires de l’Agenda publiés');
    assert.ok(Number.isInteger(p.data.booking.min_notice_hours) && Number.isInteger(p.data.booking.change_notice_hours), 'délais de réservation publiés');
  });
  await test('Changement de mot de passe', async () => {
    const r = await client('POST', '/api/auth/password', { current: 'motdepasse123', next: 'nouveau-mdp-456' }); assert.strictEqual(r.status, 200);
    const me = await client('GET', '/api/auth/me'); assert.ok(me.data.user, 'la session courante reste active');
  });
  await test('Temps réel : flux refusé sans connexion', async () => {
    const r = await fetch(BASE + '/api/events', { headers: { 'X-Velona': '1' } });
    assert.strictEqual(r.status, 401);
  });
  await test('Temps réel : nouveau message, « en train d’écrire », sans contenu dans les événements', async () => {
    // Le cookie de session du client est lu via un appel authentifié de l'agent
    const me = await client('GET', '/api/auth/me'); assert.ok(me.data.user);
    const cookie = client.cookie();
    const ctrl = new AbortController();
    const res = await fetch(BASE + '/api/events', { headers: { cookie }, signal: ctrl.signal });
    assert.strictEqual(res.status, 200); assert.match(res.headers.get('content-type'), /text\/event-stream/);
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
    const waitFor = async (name, ms = 3000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const m = new RegExp(`event: ${name}\\ndata: (.*)\\n\\n`).exec(buf);
        if (m) { buf = buf.slice(m.index + m[0].length); return JSON.parse(m[1]); }
        const chunk = await Promise.race([reader.read(), new Promise((r) => setTimeout(() => r({ timeout: true }), end - Date.now()))]);
        if (chunk.timeout || chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
      }
      throw new Error(`événement « ${name} » non reçu`);
    };
    await waitFor('ready');
    const sent = await client('POST', '/api/me/messages', { body: 'Message confidentiel temps réel' });
    const ev = await waitFor('message');
    assert.strictEqual(ev.id, sent.data.id); assert.strictEqual(ev.client_id, clientId);
    assert.ok(!JSON.stringify(ev).includes('confidentiel'), 'aucun contenu dans l’événement');
    await client('POST', '/api/me/typing');
    assert.strictEqual((await waitFor('typing')).who, 'client');
    const inc = await client('GET', `/api/me/messages?after=${sent.data.id - 1}`);
    assert.ok(inc.data.messages.length >= 1 && inc.data.messages.every((m) => m.id >= sent.data.id), 'chargement incrémental');
    const unread = await client('GET', '/api/me/messages/unread'); assert.strictEqual(unread.data.unread, 0);
    ctrl.abort();
  });
  await test('PDF : menus et factures réservés à leur propriétaire, vrai fichier PDF', async () => {
    const anonR = await fetch(`${BASE}/api/me/menu/pdf`); assert.strictEqual(anonR.status, 401);
    const headers = { cookie: client.cookie() };
    assert.strictEqual((await fetch(`${BASE}/api/me/menu/pdf?week=2020-01-06`, { headers })).status, 404, 'semaine sans menu');
    assert.strictEqual((await fetch(`${BASE}/api/me/invoices/999999999/pdf`, { headers })).status, 404, 'facture d’un autre ou inexistante');
    // Menu de la semaine composé par Annick dans le test « Menu de la semaine (cockpit → client) »
    const week = (await client('GET', '/api/me/next-weeks')).data.weeks[1];
    const r = await fetch(`${BASE}/api/me/menu/pdf?week=${week}`, { headers });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.headers.get('content-type'), 'application/pdf');
    assert.match(r.headers.get('content-disposition'), /attachment; filename="menus-velona-\d{4}-\d{2}-\d{2}\.pdf"/);
    const buf = Buffer.from(await r.arrayBuffer());
    assert.strictEqual(buf.subarray(0, 8).toString(), '%PDF-1.4'); assert.ok(buf.toString('latin1').trimEnd().endsWith('%%EOF'));
    const other = agent();
    await other('POST', '/api/auth/register', { first_name: 'Autre', last_name: 'Client', email: `autre${Date.now()}@velona.test`, phone: '1', password: 'motdepasse123', consent: true });
    const otherMenu = await fetch(`${BASE}/api/me/menu/pdf?week=${week}`, { headers: { cookie: other.cookie() } });
    assert.strictEqual(otherMenu.status, 404, 'un autre client ne reçoit pas ce menu');
  });
  await test('Mes données : export complet, sans les notes internes d’Annick', async () => {
    await admin('PUT', '/api/admin/consultations/' + (await admin('GET', '/api/admin/clients/' + clientId)).data.consultations[0].id, { internal_notes: 'Note privée de travail' });
    const anonR = await fetch(BASE + '/api/me/export'); assert.strictEqual(anonR.status, 401);
    const r = await fetch(BASE + '/api/me/export', { headers: { cookie: client.cookie() } });
    assert.strictEqual(r.status, 200); assert.match(r.headers.get('content-disposition'), /attachment; filename="velona-mes-donnees-\d{4}-\d{2}-\d{2}\.json"/);
    const text = await r.text(); const data = JSON.parse(text);
    assert.strictEqual(data.compte.id, clientId); assert.ok(data.check_ins.length >= 1); assert.ok(data.consultations.length >= 1);
    assert.ok(data.messages.length >= 1); assert.ok(data.factures.length >= 1); assert.strictEqual(data.fiche_de_renseignements.allergies, 'Arachides');
    assert.ok(data.journal_des_repas.some((l) => l.comment === 'Parfait, ajoutez un fruit.'), 'journal des repas inclus');
    assert.ok(data.habitudes.some((h) => h.code === 'eau' && h.jour), 'habitudes incluses');
    assert.ok(data.reussites.some((r) => r.code === 'premier_checkin'), 'réussites incluses');
    assert.ok(!text.includes('Note privée de travail') && !text.includes('password'), 'ni notes internes ni mot de passe');
  });
  await test('Notifications push : configuration publique, abonnement réservé aux comptes', async () => {
    const c = await anon('GET', '/api/push/config'); assert.strictEqual(c.status, 200);
    const r = await anon('POST', '/api/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: {} }); assert.strictEqual(r.status, 401);
  });
  await test('Notifications push : adresse non autorisée refusée, abonnement puis désabonnement', async () => {
    const cfg = await anon('GET', '/api/push/config');
    if (!cfg.data.enabled) return; // clés VAPID absentes : rien d'autre à vérifier
    const crypto = require('crypto');
    const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
    const keys = { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
    const bad = await client('POST', '/api/push/subscribe', { endpoint: 'https://127.0.0.1:5432/', keys }); assert.strictEqual(bad.status, 400);
    const endpoint = `https://fcm.googleapis.com/fcm/send/test-${Date.now()}`;
    const ok = await client('POST', '/api/push/subscribe', { endpoint, keys }); assert.strictEqual(ok.status, 200, JSON.stringify(ok.data));
    const un = await client('POST', '/api/push/unsubscribe', { endpoint }); assert.strictEqual(un.status, 200);
    const t = await client('POST', '/api/push/test'); assert.strictEqual(t.status, 400, 'plus aucun appareil abonné');
  });
  await test('Mot de passe oublié : même réponse que le compte existe ou non', async () => {
    const known = await anon('POST', '/api/auth/forgot', { email });
    const unknown = await anon('POST', '/api/auth/forgot', { email: 'personne-' + email });
    assert.strictEqual(known.status, 200); assert.deepStrictEqual(known.data, unknown.data);
  });
  await test('Mot de passe oublié : lien invalide refusé', async () => {
    const r = await anon('POST', '/api/auth/reset', { token: 'faux-jeton', password: 'autre-mdp-789' });
    assert.strictEqual(r.status, 400);
  });
  await test('Mot de passe oublié : réinitialisation complète, lien à usage unique', async () => {
    // Le jeton n'existe que dans l'e-mail : on en dépose un directement dans la base de TEST
    // (celle du serveur lancé par test/run-local.js). Jamais dans la base de travail.
    if (!TEST_DATABASE_URL) throw new Skip('TEST_DATABASE_URL non défini (lancer « npm test »)');
    process.env.DATABASE_URL = TEST_DATABASE_URL; // avant le premier require : core.js ne l'écrase pas
    const { db, sha256 } = require('../src/lib/core');
    const token = 'jeton-test-' + Date.now();
    await db.query(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '30 minutes')`, [sha256(token), clientId]);
    const other = agent();
    await other('POST', '/api/auth/login', { email, password: 'nouveau-mdp-456' });
    const short = await anon('POST', '/api/auth/reset', { token, password: 'court' });
    assert.strictEqual(short.status, 400, 'mot de passe trop court refusé');
    const r = await client('POST', '/api/auth/reset', { token, password: 'reinit-mdp-789' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.user.id, clientId);
    const again = await anon('POST', '/api/auth/reset', { token, password: 'encore-mdp-000' });
    assert.strictEqual(again.status, 400, 'lien déjà utilisé');
    const old = await anon('POST', '/api/auth/login', { email, password: 'nouveau-mdp-456' });
    assert.strictEqual(old.status, 401, 'ancien mot de passe refusé');
    const revoked = await other('GET', '/api/auth/me'); assert.strictEqual(revoked.data.user, null, 'autres appareils déconnectés');
    const me = await client('GET', '/api/auth/me'); assert.strictEqual(me.data.user.id, clientId, 'connecté après réinitialisation');
    await db.pool.end();
  });
  await test('Réinitialisation par Annick + désactivation', async () => {
    const r = await admin('POST', `/api/admin/clients/${clientId}/reset-password`); assert.ok(r.data.temp_password.length >= 10);
    const me = await client('GET', '/api/auth/me'); assert.strictEqual(me.data.user, null, 'sessions révoquées');
  });
  await test('Injection SQL dans la recherche sans effet', async () => {
    const r = await admin('GET', "/api/admin/clients?q=" + encodeURIComponent("' OR 1=1 --")); assert.strictEqual(r.status, 200); assert.strictEqual(r.data.clients.length, 0);
  });
  await test('Assistant IA de la FAQ : sans clé Gemini, indisponible (le site utilise la FAQ écrite)', async () => {
    assert.strictEqual((await anon('GET', '/api/public/settings')).data.assistant, false);
    const r = await anon('POST', '/api/public/assistant', { messages: [{ from: 'me', text: 'Bonjour' }] });
    assert.strictEqual(r.status, 503);
  });
  await test('Coordonnées publiques : une seule source (Paramètres), aucune adresse personnelle par défaut', async () => {
    const before = (await anon('GET', '/api/public/settings')).data.cabinet;
    const r = await admin('PUT', '/api/admin/settings', { cabinet: { email: 'contact-test@velona.test', whatsapp: '+261 34 00 000 00' } }); assert.strictEqual(r.status, 200);
    const p = (await anon('GET', '/api/public/settings')).data.cabinet;
    assert.strictEqual(p.email, 'contact-test@velona.test'); assert.strictEqual(p.whatsapp, '+261 34 00 000 00');
    await admin('PUT', '/api/admin/settings', { cabinet: { email: before.email || '', whatsapp: before.whatsapp || '' } });
    // Lecture du fichier (et non require) : charger src/lib ouvrirait une connexion à la base de DATABASE_URL
    const domainSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'lib', 'domain.js'), 'utf8');
    assert.ok(!/@gmail\./i.test(domainSrc), 'pas d’e-mail personnel dans le code');
  });
  await test('Suppression du compte : confirmée, factures en attente d’abord, données effacées, factures gardées', async () => {
    const gone = agent(); const goneEmail = `supprime${Date.now()}@velona.test`;
    const reg = await gone('POST', '/api/auth/register', { first_name: 'Àsupprimer', last_name: 'Test', email: goneEmail, phone: '034', password: 'motdepasse123', consent: true });
    const goneId = reg.data.user.id;
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const ck = await gone('POST', '/api/me/checkins', { weight: 80, photo: png });
    const meal = await gone('POST', '/api/me/meal-logs', { slot: 'dejeuner', photo: png });
    await gone('POST', '/api/me/messages', { body: 'Bonjour' });
    const inv = await admin('POST', '/api/admin/invoices', { client_id: goneId, items: [{ label: 'Bilan', amount_mga: 50000 }] });
    const wrong = await gone('POST', '/api/me/delete', { password: 'mauvais', confirm: 'SUPPRIMER' }); assert.strictEqual(wrong.status, 400, 'mauvais mot de passe');
    const noConfirm = await gone('POST', '/api/me/delete', { password: 'motdepasse123' }); assert.strictEqual(noConfirm.status, 400, 'confirmation obligatoire');
    const unpaid = await gone('POST', '/api/me/delete', { password: 'motdepasse123', confirm: 'SUPPRIMER' }); assert.strictEqual(unpaid.status, 400, 'facture en attente');
    await admin('POST', `/api/admin/invoices/${inv.data.id}/confirm`, { method: 'especes' });
    const ok = await gone('POST', '/api/me/delete', { password: 'motdepasse123', confirm: 'SUPPRIMER' }); assert.strictEqual(ok.status, 200, JSON.stringify(ok.data));
    assert.strictEqual((await gone('GET', '/api/auth/me')).data.user, null, 'déconnecté');
    assert.strictEqual((await anon('POST', '/api/auth/login', { email: goneEmail, password: 'motdepasse123' })).status, 401, 'connexion impossible');
    const d = await admin('GET', '/api/admin/clients/' + goneId);
    assert.strictEqual(d.data.user.active, false); assert.ok(!d.data.user.email.includes(goneEmail.split('@')[0]), 'e-mail effacé');
    assert.strictEqual(d.data.user.phone, null); assert.strictEqual(d.data.checkins.length, 0); assert.strictEqual(d.data.profile, null);
    assert.strictEqual(d.data.invoices.length, 1, 'facture conservée'); assert.strictEqual(d.data.user.last_name, 'Test', 'nom gardé pour la facture');
    let photoStatus;
    for (let i = 0; i < 10 && photoStatus !== 404; i++) {
      photoStatus = (await admin('GET', '/api/files/' + ck.data.photo)).status;
      if (photoStatus !== 404) await new Promise((r) => setTimeout(r, 100));
    }
    assert.strictEqual(photoStatus, 404, 'photo effacée du disque');
    assert.strictEqual((await admin('GET', '/api/files/' + meal.data.photo)).status, 404, 'photo du journal effacée');
    assert.strictEqual((await admin('GET', `/api/admin/clients/${goneId}/meal-logs`)).data.logs.length, 0, 'journal effacé');
    assert.strictEqual((await admin('GET', `/api/admin/clients/${goneId}/messages`)).data.messages.length, 0, 'messages effacés');
  });
  await test('Suppression d’un client par Annick : factures en attente d’abord, données effacées, retiré de la liste', async () => {
    const other = agent(); const email = `parannick${Date.now()}@velona.test`;
    // Compte créé par Annick (cas typique d'un compte créé par erreur)
    const created = await admin('POST', '/api/admin/clients', { first_name: 'Parannick', last_name: 'Effacé', email, phone: '034' });
    assert.strictEqual(created.status, 200, JSON.stringify(created.data));
    const id = created.data.id;
    assert.strictEqual((await other('POST', '/api/auth/login', { email, password: created.data.temp_password })).status, 200);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const ck = await other('POST', '/api/me/checkins', { weight: 70, photo: png });
    const inv = await admin('POST', '/api/admin/invoices', { client_id: id, items: [{ label: 'Bilan', amount_mga: 50000 }] });
    assert.strictEqual((await other('POST', `/api/admin/clients/${id}/delete`)).status, 403, 'un client ne peut pas utiliser la route d’Annick');
    const unpaid = await admin('POST', `/api/admin/clients/${id}/delete`); assert.strictEqual(unpaid.status, 400, 'facture en attente');
    await admin('POST', `/api/admin/invoices/${inv.data.id}/cancel`);
    const ok = await admin('POST', `/api/admin/clients/${id}/delete`); assert.strictEqual(ok.status, 200, JSON.stringify(ok.data));
    assert.strictEqual((await other('GET', '/api/auth/me')).data.user, null, 'client déconnecté');
    assert.strictEqual((await anon('POST', '/api/auth/login', { email, password: created.data.temp_password })).status, 401, 'connexion impossible');
    const d = await admin('GET', '/api/admin/clients/' + id);
    assert.strictEqual(d.data.checkins.length, 0); assert.strictEqual(d.data.profile, null); assert.strictEqual(d.data.invoices.length, 1, 'facture conservée');
    const list = (await admin('GET', '/api/admin/clients')).data.clients;
    assert.ok(!list.some((c) => c.id === id), 'retiré de la liste des clients');
    assert.ok(list.length > 0, 'les autres clients restent listés');
    let photoStatus;
    for (let i = 0; i < 10 && photoStatus !== 404; i++) {
      photoStatus = (await admin('GET', '/api/files/' + ck.data.photo)).status;
      if (photoStatus !== 404) await new Promise((r) => setTimeout(r, 100));
    }
    assert.strictEqual(photoStatus, 404, 'photo effacée du disque');
    assert.strictEqual((await admin('POST', `/api/admin/clients/${id}/delete`)).status, 404, 'déjà supprimé');
  });
  await test('Déconnexion', async () => {
    await admin('POST', '/api/auth/logout'); const r = await admin('GET', '/api/admin/dashboard'); assert.strictEqual(r.status, 401);
  });
  await test('Limite de tentatives : changer X-Forwarded-For ne la contourne pas', async () => {
    let last;
    for (let i = 0; i < 25 && (!last || last.status !== 429); i++) {
      const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Velona': '1', 'X-Forwarded-For': `10.1.2.${i}` },
        body: JSON.stringify({ email: `inconnu${i}@velona.test`, password: 'faux-mot-de-passe' }) });
      last = r;
    }
    assert.strictEqual(last.status, 429, 'bloqué malgré une adresse différente à chaque essai');
  });

  for (const r of results) console.log(r[0].padEnd(6), r[1], r[2] ? '→ ' + r[2] : '');
  const failed = results.filter((r) => r[0] === 'ÉCHEC').length;
  const skipped = results.filter((r) => r[0] === 'IGNORÉ').length;
  console.log(`\n${results.length - failed - skipped}/${results.length} tests réussis${skipped ? ` (${skipped} ignoré${skipped > 1 ? 's' : ''})` : ''}`);
  process.exit(failed ? 1 : 0);
})();
