'use strict';
// Parcours client et droits associés.
//   prospect : compte créé, pas encore de programme → test, fiche, UN bilan à la fois, messages limités
//   actif    : programme en cours (ou accès ouvert par Annick) → tout l'espace client
//   ancien   : programme terminé, sans nouveau → historique en lecture, nouveau bilan possible
// Le statut découle des programmes : rien à cocher pour Annick, la création du programme suffit.
const { db, config, sha256, randomToken } = require('./core');
const { HttpError } = require('./http');
const { notify } = require('./mailer');

const VERIFY_DAYS = 7;
const PROSPECT_MESSAGES_PER_DAY = 5;

// Condition SQL « le client a accès à tout l'espace » (alias de la table users en paramètre)
const hasAccessSql = (u = 'u') => `(EXISTS (SELECT 1 FROM programs p WHERE p.client_id = ${u}.id AND p.status = 'actif')
  OR EXISTS (SELECT 1 FROM client_profiles cp WHERE cp.user_id = ${u}.id AND cp.manual_access))`;

async function stageOf(userId) {
  const r = await db.one(`SELECT u.email_verified_at,
      EXISTS (SELECT 1 FROM programs p WHERE p.client_id = u.id AND p.status = 'actif') AS has_active,
      EXISTS (SELECT 1 FROM programs p WHERE p.client_id = u.id) AS has_any,
      coalesce((SELECT manual_access FROM client_profiles WHERE user_id = u.id), false) AS manual
    FROM users u WHERE u.id = $1`, [userId]);
  if (!r) return { stage: 'prospect', email_verified: false, manual_access: false };
  return {
    stage: r.has_active || r.manual ? 'actif' : r.has_any ? 'ancien' : 'prospect',
    email_verified: !!r.email_verified_at,
    manual_access: r.manual,
  };
}

const REASONS = {
  checkin: 'Le suivi chaque semaine commence avec votre programme, après votre bilan avec Annick.',
  meals: 'Les repas livrés sont réservés aux clients en programme. Réservez d\'abord votre bilan avec Annick.',
};

// Refuse l'action si le client n'a pas un programme en cours
async function requireActive(user, what) {
  const s = await stageOf(user.id);
  if (s.stage !== 'actif') throw new HttpError(403, REASONS[what] || 'Disponible dès que votre programme commence.', { code: 'programme_requis', stage: s.stage });
  return s;
}

// Lien de confirmation d'adresse e-mail (valable 7 jours ; seule l'empreinte du jeton est stockée)
async function sendVerification(user, { welcome = false } = {}) {
  const token = randomToken(32);
  await db.query('DELETE FROM email_verifications WHERE user_id = $1', [user.id]);
  await db.query(`INSERT INTO email_verifications (token_hash, user_id, expires_at) VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [sha256(token), user.id, String(VERIFY_DAYS)]);
  const link = `${config.appUrl}/verifier-email?token=${token}`;
  notify(user.email, welcome ? 'Bienvenue chez Vélona : confirmez votre adresse' : 'Confirmez votre adresse e-mail Vélona',
    `Bonjour ${user.first_name},\n\n${welcome ? 'Votre espace Vélona est prêt. ' : ''}Pour réserver votre bilan, confirmez votre adresse e-mail en ouvrant ce lien (valable ${VERIFY_DAYS} jours) :\n\n${link}\n\nSi vous n'avez pas créé de compte Vélona, ignorez simplement cet e-mail.\n\nÀ très vite,\nAnnick`);
}

async function verifyEmail(token) {
  const row = await db.one(`DELETE FROM email_verifications WHERE token_hash = $1 AND expires_at > now() RETURNING user_id`, [sha256(String(token || ''))]);
  if (!row) throw new HttpError(400, 'Ce lien n\'est plus valable. Demandez-en un nouveau depuis votre espace.');
  await db.query('UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1', [row.user_id]);
  return row.user_id;
}

// Prospects et anciens clients : quelques messages par jour (protège la messagerie d'Annick)
async function checkMessageQuota(user) {
  const s = await stageOf(user.id);
  if (s.stage === 'actif') return;
  const n = await db.one(`SELECT count(*)::int AS n FROM messages WHERE client_id = $1 AND sender_id = $1 AND created_at > now() - interval '1 day'`, [user.id]);
  if (n.n >= PROSPECT_MESSAGES_PER_DAY) throw new HttpError(429, 'Vous avez déjà envoyé plusieurs messages aujourd\'hui. Annick vous répond sous 24 h.');
}

// Ménage : comptes jamais confirmés, sans aucune activité, créés il y a plus de 6 mois
async function purgeAbandoned() {
  await db.query('DELETE FROM email_verifications WHERE expires_at < now()');
  return db.many(`DELETE FROM users u WHERE u.role = 'client' AND u.email_verified_at IS NULL AND u.created_at < now() - interval '6 months'
      AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM programs p WHERE p.client_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.client_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM consultations c WHERE c.client_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM checkins c WHERE c.client_id = u.id)
    RETURNING u.id`);
}

module.exports = { stageOf, requireActive, hasAccessSql, sendVerification, verifyEmail, checkMessageQuota, purgeAbandoned, PROSPECT_MESSAGES_PER_DAY };
