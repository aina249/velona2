'use strict';
const { db, v, config, hashPassword, verifyPassword, sha256, randomToken, todayLocal, addDays } = require('../lib/core');
const { HttpError } = require('../lib/http');
const auth = require('../lib/auth');
const oauth = require('../lib/oauth');
const { getSettings } = require('../lib/domain');
const { notify } = require('../lib/mailer');
const assistant = require('../lib/assistant');

// Décalage horaire (minutes) d'un fuseau à un instant donné
function tzOffsetMin(tz, date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(date).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}
function localToUtc(dateStr, timeStr, tz) {
  const naive = new Date(`${dateStr}T${timeStr.slice(0, 5)}:00Z`);
  return new Date(naive.getTime() - tzOffsetMin(tz, naive) * 60000);
}

// Rendez-vous à venir ou en cours, en millisecondes [début, fin[
async function busyRanges(excludeId = null) {
  const rows = await db.many(`SELECT starts_at, duration_min FROM appointments
    WHERE status <> 'annule' AND starts_at + duration_min * interval '1 minute' > now() AND ($1::int IS NULL OR id <> $1)`, [excludeId]);
  return rows.map((r) => { const s = new Date(r.starts_at).getTime(); return [s, s + (r.duration_min || 60) * 60000]; });
}
const overlaps = (ranges, start, end) => ranges.some(([s, e]) => start < e && end > s);

// Vrai si l'horaire [startsAt, startsAt + minutes[ chevauche un autre rendez-vous (excludeId : celui qu'on déplace)
async function slotOverlaps(startsAt, minutes, excludeId = null) {
  const start = new Date(startsAt).getTime();
  return overlaps(await busyRanges(excludeId), start, start + minutes * 60000);
}

// Créneaux disponibles pour les prochains jours
async function availableSlots() {
  const s = await getSettings();
  const step = s.agenda.slot_minutes || 60;
  const rows = await db.many('SELECT weekday, start_time, end_time FROM availability ORDER BY weekday, start_time');
  // Plages occupées (début, fin) : un créneau est refusé s'il empiète sur un rendez-vous, même de durée différente
  const busy = await busyRanges();
  const minStart = Date.now() + (s.agenda.min_notice_hours || 12) * 3600000;
  const today = todayLocal();
  const out = [];
  for (let i = 0; i <= (s.agenda.days_ahead || 21); i++) {
    const date = addDays(today, i);
    const wd = new Date(date + 'T00:00:00Z').getUTCDay();
    for (const r of rows.filter((x) => x.weekday === wd)) {
      const [sh, sm] = r.start_time.split(':').map(Number);
      const [eh, em] = r.end_time.split(':').map(Number);
      for (let t = sh * 60 + sm; t + step <= eh * 60 + em; t += step) {
        const hhmm = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
        const at = localToUtc(date, hhmm, config.timezone);
        if (at.getTime() < minStart || overlaps(busy, at.getTime(), at.getTime() + step * 60000)) continue;
        out.push({ date, time: hhmm, starts_at: at.toISOString() });
      }
    }
  }
  return out;
}

const VITALITY_QUESTIONS = 12;
const RESET_MINUTES = 30;

module.exports = (r) => {
  // Lancement et retour des connexions Google / Facebook. Ces routes font une
  // redirection navigateur, elles ne répondent donc pas en JSON.
  r.get('/api/auth/oauth/providers', async () => ({ providers: oauth.availableProviders() }));
  r.get('/api/auth/oauth/:provider', async (req, res) => oauth.start(req, res, req.params.provider));
  r.get('/api/auth/oauth/:provider/callback', async (req, res) => oauth.callback(req, res, req.params.provider));

  r.post('/api/auth/register', async (req, res) => {
    auth.rateLimit('register:' + auth.clientIp(req), 10);
    const b = req.body;
    const first = v.str(b.first_name, 'prénom', { required: true, max: 80 });
    const last = v.str(b.last_name, 'nom', { required: true, max: 80 });
    const email = v.email(b.email);
    const phone = v.str(b.phone, 'téléphone', { required: true, max: 30 });
    const password = v.password(b.password, 'mot de passe', { email });
    if (b.consent !== true) throw new HttpError(400, 'Votre accord est nécessaire pour créer le compte', { field: 'consentement' });
    const exists = await db.one('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (exists) throw new HttpError(409, 'Un compte existe déjà avec cet e-mail', { field: 'e-mail' });
    const user = await db.tx(async (t) => {
      const u = await t.one(`INSERT INTO users (role, email, phone, password_hash, first_name, last_name)
        VALUES ('client', $1, $2, $3, $4, $5) RETURNING *`, [email, phone, hashPassword(password), first, last]);
      await t.query('INSERT INTO client_profiles (user_id, consent_at) VALUES ($1, now())', [u.id]);
      // Rattache le test de vitalité passé juste avant, seulement avec son jeton secret
      const testId = v.int(b.test_id, 'test', { min: 1 });
      const testToken = v.str(b.test_token, 'test', { max: 100 });
      if (testId && testToken) {
        await t.query('UPDATE vitality_tests SET user_id = $1, converted = true WHERE id = $2 AND token_hash = $3 AND user_id IS NULL',
          [u.id, testId, sha256(testToken)]);
      }
      return u;
    });
    await auth.createSession(res, user.id);
    notify(email, 'Bienvenue chez Vélona', `Bonjour ${first},\n\nVotre espace Vélona est prêt. Vous pouvez dès maintenant réserver votre bilan et suivre vos progrès : ${config.appUrl}\n\nÀ très vite,\nAnnick`);
    return { user: auth.publicUser(user) };
  });

  r.post('/api/auth/login', async (req, res) => {
    const email = v.email(req.body.email);
    const password = v.str(req.body.password, 'mot de passe', { required: true, max: 200 });
    const ip = auth.clientIp(req);
    auth.rateLimit('login:' + ip, 20);
    // Par compte ET par adresse : quelqu'un qui tape exprès de mauvais mots de passe sur l'e-mail
    // d'Annick ne la bloque plus (elle se connecte depuis une autre adresse).
    auth.rateLimit(`login:${email}:${ip}`, 10);
    // Plafond par compte, toutes adresses confondues, contre une attaque répartie sur de nombreuses adresses
    auth.rateLimit('login-account:' + email, 50);
    const u = await auth.checkLogin(email, password);
    if (!u) throw new HttpError(401, 'E-mail ou mot de passe incorrect');
    await auth.createSession(res, u.id);
    return { user: auth.publicUser(u) };
  });

  r.post('/api/auth/logout', async (req, res) => { await auth.destroySession(req, res); return { ok: true }; });

  r.get('/api/auth/me', async (req) => ({ user: auth.publicUser(req.user) }));

  r.post('/api/auth/password', auth.requireAuth(), async (req) => {
    const current = v.str(req.body.current, 'mot de passe actuel', { required: true, max: 200 });
    const next = v.password(req.body.next, 'nouveau mot de passe', { email: req.user.email });
    const u = await db.one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!verifyPassword(current, u.password_hash)) throw new HttpError(400, 'Mot de passe actuel incorrect', { field: 'mot de passe actuel' });
    await db.query('UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2', [hashPassword(next), req.user.id]);
    // Déconnecte les autres appareils
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> encode(sha256(convert_to($2, \'UTF8\')), \'hex\')', [req.user.id, req.cookies.vsid || '']);
    return { ok: true };
  });

  // Mot de passe oublié : la réponse est toujours identique, pour ne pas révéler
  // quelles adresses ont un compte. Le lien est valable RESET_MINUTES et à usage unique.
  r.post('/api/auth/forgot', async (req) => {
    auth.rateLimit('forgot:' + auth.clientIp(req), 10, 60 * 60 * 1000);
    const email = v.email(req.body.email);
    auth.rateLimit('forgot:' + email, 3, 60 * 60 * 1000);
    const u = await db.one('SELECT id, email, first_name, active FROM users WHERE lower(email) = lower($1)', [email]);
    if (u && u.active) {
      const token = randomToken(32);
      await db.tx(async (t) => {
        await t.query('DELETE FROM password_resets WHERE user_id = $1', [u.id]);
        await t.query(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
          [sha256(token), u.id, String(RESET_MINUTES)]);
      });
      notify(u.email, 'Réinitialiser votre mot de passe Vélona',
        `Bonjour ${u.first_name},\n\nVous avez demandé à changer votre mot de passe. Cliquez sur ce lien pour en choisir un nouveau (valable ${RESET_MINUTES} minutes, une seule fois) :\n\n${config.appUrl}/reinitialiser?token=${token}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez simplement cet e-mail : votre mot de passe actuel reste valable.\n\nAnnick`);
    }
    return { ok: true };
  });

  r.post('/api/auth/reset', async (req, res) => {
    auth.rateLimit('reset:' + auth.clientIp(req), 20, 60 * 60 * 1000);
    const token = v.str(req.body.token, 'lien', { required: true, max: 100 });
    const password = v.password(req.body.password, 'mot de passe');
    const user = await db.tx(async (t) => {
      // Consommation atomique du jeton : deux requêtes simultanées ne peuvent pas l'utiliser deux fois
      const row = await t.one(`UPDATE password_resets SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`, [sha256(token)]);
      if (!row) throw new HttpError(400, 'Ce lien n’est plus valable. Faites une nouvelle demande.');
      const u = await t.one(`UPDATE users SET password_hash = $1, must_change_password = false
        WHERE id = $2 AND active RETURNING *`, [hashPassword(password), row.user_id]);
      if (!u) throw new HttpError(400, 'Ce lien n’est plus valable. Faites une nouvelle demande.');
      // Déconnecte tous les appareils et invalide les autres liens éventuels
      await t.query('DELETE FROM sessions WHERE user_id = $1', [u.id]);
      await t.query('DELETE FROM password_resets WHERE user_id = $1 AND token_hash <> $2', [u.id, sha256(token)]);
      return u;
    });
    await auth.createSession(res, user.id);
    notify(user.email, 'Votre mot de passe Vélona a été modifié',
      `Bonjour ${user.first_name},\n\nVotre mot de passe vient d'être modifié et vos autres appareils ont été déconnectés.\nSi ce n'est pas vous, écrivez immédiatement à Annick.\n\nAnnick`);
    return { user: auth.publicUser(user) };
  });

  // Test de vitalité (public)
  r.post('/api/public/vitality', async (req) => {
    auth.rateLimit('vitality:' + auth.clientIp(req), 30, 60 * 60 * 1000);
    const answers = req.body.answers;
    if (!Array.isArray(answers) || answers.length !== VITALITY_QUESTIONS || !answers.every((a) => Number.isInteger(a) && a >= 0 && a <= 3)) {
      throw new HttpError(400, 'Réponses invalides');
    }
    const score = Math.round(answers.reduce((s, a) => s + a, 0) / (VITALITY_QUESTIONS * 3) * 100);
    // Jeton remis au seul visiteur : il prouve que c'est bien son test (contact, rattachement au compte)
    const token = randomToken(24);
    const row = await db.one(`INSERT INTO vitality_tests (user_id, first_name, contact, answers, score, token_hash) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, score`,
      [req.user ? req.user.id : null, v.str(req.body.first_name, 'prénom', { max: 80 }), v.str(req.body.contact, 'contact', { max: 120 }), JSON.stringify(answers), score, sha256(token)]);
    return { ...row, token };
  });

  r.post('/api/public/vitality/:id/contact', async (req) => {
    auth.rateLimit('vitality-contact:' + auth.clientIp(req), 20, 60 * 60 * 1000);
    const id = v.id(req.params.id);
    const token = v.str(req.body.token, 'test', { required: true, max: 100 });
    const first = v.str(req.body.first_name, 'prénom', { required: true, max: 80 });
    const contact = v.str(req.body.contact, 'contact', { required: true, max: 120 });
    const row = await db.one(`UPDATE vitality_tests SET first_name = $1, contact = $2
      WHERE id = $3 AND token_hash = $4 AND created_at > now() - interval '1 day' RETURNING id`, [first, contact, id, sha256(token)]);
    if (!row) throw new HttpError(404, 'Test introuvable ou expiré. Refaites le test pour être recontacté.');
    return { ok: true };
  });

  r.get('/api/public/settings', async () => {
    const [s, hours] = await Promise.all([
      getSettings(),
      db.many(`SELECT weekday, to_char(start_time, 'HH24:MI') AS start_time, to_char(end_time, 'HH24:MI') AS end_time FROM availability ORDER BY weekday, start_time`),
    ]);
    // Horaires de consultation (Agenda) et délais de réservation (Paramètres) : affichés sur la page Contact
    return { cabinet: s.cabinet, prices: s.prices, payment: s.payment, delivery: s.delivery, hours,
      assistant: assistant.isConfigured(), // assistant IA de la FAQ disponible (clé Gemini renseignée)
      booking: { min_notice_hours: s.agenda.min_notice_hours, change_notice_hours: s.agenda.change_notice_hours } };
  });

  r.get('/api/public/slots', async () => ({ slots: await availableSlots() }));

  // Assistant IA de la FAQ. 503 = indisponible : le site répond alors avec la FAQ écrite à l'avance.
  r.post('/api/public/assistant', async (req) => {
    if (!assistant.isConfigured()) throw new HttpError(503, 'Assistant IA non configuré');
    // Offre gratuite de Gemini limitée : quelques questions par visiteur et par quart d'heure
    auth.rateLimit('assistant:' + auth.clientIp(req), 20, 15 * 60 * 1000);
    const messages = req.body.messages;
    if (!Array.isArray(messages) || !messages.length || messages.length > 30) throw new HttpError(400, 'Conversation invalide');
    const last = messages[messages.length - 1];
    if (!last || last.from !== 'me' || typeof last.text !== 'string' || !last.text.trim()) throw new HttpError(400, 'Question vide');
    if (last.text.length > 500) throw new HttpError(400, 'Question trop longue (500 caractères maximum)');
    const [s, hours] = await Promise.all([
      getSettings(),
      db.many(`SELECT weekday, to_char(start_time, 'HH24:MI') AS start_time, to_char(end_time, 'HH24:MI') AS end_time FROM availability ORDER BY weekday, start_time`),
    ]);
    try {
      return { reply: await assistant.ask({ messages, settings: s, hours }) };
    } catch (err) {
      console.error('Assistant IA indisponible :', err.message); // jamais la clé ni la conversation
      throw new HttpError(503, 'Assistant IA indisponible');
    }
  });
};

module.exports.availableSlots = availableSlots;
module.exports.slotOverlaps = slotOverlaps;
module.exports.localToUtc = localToUtc;
