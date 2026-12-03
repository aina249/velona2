'use strict';
// Tests de bout en bout de l'API (serveur lancé sur BASE, base avec données de démonstration).
// Lancement : node test/api.test.js
const assert = require('assert');
const BASE = process.env.BASE || 'http://localhost:3000';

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
async function test(name, fn) {
  try { await fn(); results.push(['OK', name]); } catch (e) { results.push(['ÉCHEC', name, e.message]); }
}

(async () => {
  const anon = agent();
  const client = agent();
  const admin = agent();
  const kitchen = agent();
  const email = `test${Date.now()}@velona.test`;
  let testId, clientId, invoiceId, slot, visioId;

  await test('CSRF : requête sans en-tête refusée', async () => {
    const r = await fetch(BASE + '/api/auth/login', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    assert.strictEqual(r.status, 403);
  });
  await test('Test de vitalité public', async () => {
    const r = await anon('POST', '/api/public/vitality', { answers: [3, 2, 2, 1, 1, 0, 2, 3, 1, 2, 2, 1] });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.data.score, 56); testId = r.data.id;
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
    const r = await client('POST', '/api/auth/register', { first_name: 'Test', last_name: 'Client', email, phone: '+261 34 11 111 11', password: 'motdepasse123', consent: true, test_id: testId });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); clientId = r.data.user.id;
  });
  await test('Inscription en double refusée', async () => {
    const r = await anon('POST', '/api/auth/register', { first_name: 'X', last_name: 'Y', email, phone: '1', password: 'motdepasse123', consent: true });
    assert.strictEqual(r.status, 409);
  });
  await test('Session client', async () => {
    const r = await client('GET', '/api/auth/me'); assert.strictEqual(r.data.user.role, 'client');
  });
  await test('Prospect : accès limité tant qu’il n’a pas de programme', async () => {
    const me = await client('GET', '/api/auth/me');
    assert.strictEqual(me.data.user.stage, 'prospect'); assert.strictEqual(me.data.user.email_verified, false);
    const ck = await client('POST', '/api/me/checkins', { weight: 70 });
    assert.strictEqual(ck.status, 403); assert.strictEqual(ck.data.details.code, 'programme_requis');
    const meals = await client('PUT', '/api/me/meals', { formula: 'equilibre', delivery_days: ['lundi'], address: 'Lot test', quartier: 'Ivandry' });
    assert.strictEqual(meals.status, 403, 'pas d’abonnement repas sans programme');
    const slots = await client('GET', '/api/me/appointments');
    const b = await client('POST', '/api/me/appointments', { starts_at: slots.data.slots[0].starts_at, format: 'cabinet' });
    assert.strictEqual(b.status, 403); assert.strictEqual(b.data.details.code, 'email_non_verifie');
    const d = await client('GET', '/api/me/dashboard'); assert.strictEqual(d.data.access.stage, 'prospect');
  });
  await test('Confirmation de l’adresse e-mail (lien à usage unique)', async () => {
    const bad = await anon('POST', '/api/auth/verify-email', { token: 'faux' }); assert.strictEqual(bad.status, 400);
    // Le jeton n'existe que dans l'e-mail : on en dépose un en base pour le compte de test
    const { db, sha256 } = require('../src/lib/core');
    const token = 'verif-test-' + Date.now();
    await db.query(`INSERT INTO email_verifications (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [sha256(token), clientId]);
    const ok = await client('POST', '/api/auth/verify-email', { token });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.data)); assert.strictEqual(ok.data.same_user, true);
    assert.strictEqual((await client('POST', '/api/auth/verify-email', { token })).status, 400, 'lien déjà utilisé');
    assert.strictEqual((await client('GET', '/api/auth/me')).data.user.email_verified, true);
  });
  await test('Prospect : un seul bilan à la fois, toujours un bilan', async () => {
    const slots = (await client('GET', '/api/me/appointments')).data.slots;
    const b = await client('POST', '/api/me/appointments', { starts_at: slots[0].starts_at, format: 'cabinet', kind: 'suivi' });
    assert.strictEqual(b.status, 200, JSON.stringify(b.data)); assert.strictEqual(b.data.kind, 'bilan', 'un prospect réserve un bilan');
    const second = await client('POST', '/api/me/appointments', { starts_at: slots[1].starts_at, format: 'cabinet' });
    assert.strictEqual(second.status, 409); assert.strictEqual(second.data.details.code, 'bilan_deja_prevu');
    assert.strictEqual((await client('POST', `/api/me/appointments/${b.data.id}/cancel`)).status, 200);
  });
  await test('Prospect : messages limités par jour', async () => {
    const other = agent();
    await other('POST', '/api/auth/register', { first_name: 'Pros', last_name: 'Pect', email: `prospect${Date.now()}@velona.test`, phone: '1', password: 'motdepasse123', consent: true });
    for (let i = 0; i < 5; i++) assert.strictEqual((await other('POST', '/api/me/messages', { body: `Question ${i + 1}` })).status, 200);
    assert.strictEqual((await other('POST', '/api/me/messages', { body: 'Une de trop' })).status, 429);
  });
  await test('Accès complet ouvert : check-in et abonnement repas possibles', async () => {
    // En production, l'accès s'ouvre quand Annick crée le programme (ou via « Ouvrir l'accès » dans le dossier)
    const { db } = require('../src/lib/core');
    await db.query('UPDATE client_profiles SET manual_access = true WHERE user_id = $1', [clientId]);
    assert.strictEqual((await client('GET', '/api/auth/me')).data.user.stage, 'actif');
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
  });
  await test('Message client + réponse automatique', async () => {
    const r = await client('POST', '/api/me/messages', { body: 'Bonjour Annick' }); assert.strictEqual(r.status, 200);
    const l = await client('GET', '/api/me/messages'); assert.strictEqual(l.data.messages.length, 2); assert.ok(l.data.messages[1].automatic);
  });
  await test('Connexion admin (mauvais mot de passe refusé)', async () => {
    const bad = await admin('POST', '/api/auth/login', { email: 'annick@velona.test', password: 'faux' }); assert.strictEqual(bad.status, 401);
    const r = await admin('POST', '/api/auth/login', { email: 'annick@velona.test', password: 'Annick-Velona-2026' }); assert.strictEqual(r.status, 200);
  });
  await test('Tableau de bord du cockpit', async () => {
    const r = await admin('GET', '/api/admin/dashboard');
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.ok(r.data.kpis.active_clients >= 5); assert.strictEqual(r.data.revenue.length, 6);
    assert.ok(r.data.alerts.some((a) => a.type === 'silence'), 'alerte silence attendue');
    assert.ok(r.data.alerts.some((a) => a.type === 'glycemie'), 'alerte glycémie attendue');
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
    const r = await admin('POST', `/api/admin/clients/${clientId}/consultations`, { weight: 73, height: 165, waist: 86, hip: 100, bp: '12/8', glucose: '1,05 g/L', conclusion: 'Programme 90 jours', peds: {} });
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
  await test('Cuisine : génération, production, courses', async () => {
    const k = await kitchen('POST', '/api/auth/login', { email: 'cuisine@velona.test', password: 'Cuisine-Velona-2026' }); assert.strictEqual(k.status, 200);
    const week = (await client('GET', '/api/me/next-weeks')).data.weeks[1];
    const g = await kitchen('POST', '/api/kitchen/generate', { week_start: week }); assert.strictEqual(g.status, 200, JSON.stringify(g.data));
    const o = await kitchen('GET', `/api/kitchen/orders?from=${week}&to=${week}`);
    const mine = o.data.orders.find((x) => x.client_id === clientId);
    assert.ok(mine, 'commande du lundi attendue'); assert.strictEqual(mine.items.length, 6, 'lundi→mercredi : 3 jours × 2 repas');
    assert.strictEqual(mine.allergies, 'Arachides');
    const s = await kitchen('GET', `/api/kitchen/shopping?from=${week}&to=${week}`); assert.ok(s.data.ingredients.length > 0);
    const inc = await kitchen('PUT', '/api/kitchen/orders/' + mine.id, { status: 'incident' }); assert.strictEqual(inc.status, 400);
    const ok = await kitchen('PUT', '/api/kitchen/orders/' + mine.id, { status: 'pret' }); assert.strictEqual(ok.data.status, 'pret');
    const forbidden = await kitchen('GET', '/api/admin/clients'); assert.strictEqual(forbidden.status, 403);
  });
  await test('Revue de check-in envoyée en message', async () => {
    const list = await admin('GET', '/api/admin/checkins?unreviewed=1');
    const c = list.data.checkins.find((x) => x.client_id === clientId);
    const r = await admin('POST', `/api/admin/checkins/${c.id}/review`, { note: 'Très bien, continuez !' }); assert.ok(r.data.reviewed_at);
    const m = await client('GET', '/api/me/messages'); assert.ok(m.data.messages.some((x) => x.body === 'Très bien, continuez !'));
  });
  await test('Paramètres (prix)', async () => {
    const r = await admin('PUT', '/api/admin/settings', { prices: { bilan: 50000 }, hack: { x: 1 } });
    assert.strictEqual(r.data.prices.bilan, 50000); assert.strictEqual(r.data.hack, undefined);
    const p = await anon('GET', '/api/public/settings'); assert.strictEqual(p.data.prices.bilan, 50000);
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
    // Menu déposé directement en base pour le client de test (la composition passe d'habitude par le cockpit)
    const { db, mondayOf, todayLocal } = require('../src/lib/core');
    const meal = await db.one('SELECT id FROM meals ORDER BY id LIMIT 1');
    if (!meal) return;
    const week = mondayOf(todayLocal());
    await db.query(`INSERT INTO menu_plans (client_id, week_start, items, note) VALUES ($1, $2, $3, 'Bonne semaine !')
      ON CONFLICT (client_id, week_start) DO UPDATE SET items = EXCLUDED.items`, [clientId, week, JSON.stringify([{ day: 0, slot: 'dejeuner', meal_id: meal.id }])]);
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
    // Le jeton n'existe que dans l'e-mail : on en dépose un directement en base (même serveur de test)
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
  await test('Déconnexion', async () => {
    await admin('POST', '/api/auth/logout'); const r = await admin('GET', '/api/admin/dashboard'); assert.strictEqual(r.status, 401);
  });

  for (const r of results) console.log(r[0].padEnd(6), r[1], r[2] ? '→ ' + r[2] : '');
  const failed = results.filter((r) => r[0] !== 'OK').length;
  console.log(`\n${results.length - failed}/${results.length} tests réussis`);
  process.exit(failed ? 1 : 0);
})();
