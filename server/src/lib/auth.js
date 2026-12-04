'use strict';
const { db, config, sha256, randomToken, verifyPassword } = require('./core');
const { HttpError } = require('./http');

const COOKIE = 'vsid';
const OAUTH_STATE_COOKIE = 'voauth';

function appendCookie(res, parts) {
  if (config.cookieSecure) parts.push('Secure');
  const value = parts.join('; ');
  const existing = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', existing ? (Array.isArray(existing) ? [...existing, value] : [existing, value]) : value);
}

function setSessionCookie(res, token, maxAgeSec) {
  appendCookie(res, [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`]);
}

function setOAuthStateCookie(res, state) {
  appendCookie(res, [`${OAUTH_STATE_COOKIE}=${state}`, 'Path=/api/auth/oauth', 'HttpOnly', 'SameSite=Lax', 'Max-Age=600']);
}

function clearOAuthStateCookie(res) {
  appendCookie(res, [`${OAUTH_STATE_COOKIE}=`, 'Path=/api/auth/oauth', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']);
}

async function createSession(res, userId) {
  const token = randomToken(32);
  const days = config.sessionDays;
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [sha256(token), userId, String(days)]);
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
  setSessionCookie(res, token, days * 86400);
}

async function destroySession(req, res) {
  const token = req.cookies[COOKIE];
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  setSessionCookie(res, '', 0);
}

// Charge l'utilisateur de la session (sans imposer la connexion)
async function loadUser(req) {
  req.user = null;
  const token = req.cookies[COOKIE];
  if (!token || token.length > 100) return;
  const u = await db.one(
    `SELECT u.id, u.role, u.email, u.phone, u.first_name, u.last_name, u.active, u.must_change_password
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
  if (u && u.active) req.user = u;
}

const requireAuth = (...roles) => (req) => {
  if (!req.user) throw new HttpError(401, 'Veuillez vous connecter');
  if (roles.length && !roles.includes(req.user.role)) throw new HttpError(403, 'Accès réservé');
};

// Limiteur de tentatives (mémoire) : 10 essais / 15 min par clé
const attempts = new Map();
function rateLimit(key, max = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const a = attempts.get(key) || { n: 0, reset: now + windowMs };
  if (now > a.reset) { a.n = 0; a.reset = now + windowMs; }
  a.n += 1;
  attempts.set(key, a);
  if (a.n > max) throw new HttpError(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
}
setInterval(() => { const now = Date.now(); for (const [k, a] of attempts) if (now > a.reset) attempts.delete(k); }, 60000).unref();

// Adresse du visiteur pour la limite de tentatives.
// Sans proxy (TRUST_PROXY absent, cas local) : l'adresse réelle de la connexion. L'en-tête
// X-Forwarded-For est ignoré, sinon il suffirait de le changer à chaque essai pour ne jamais être bloqué.
// Derrière un proxy de confiance : la DERNIÈRE adresse de l'en-tête, celle ajoutée par le proxy
// (les précédentes peuvent avoir été inventées par le visiteur).
function clientIp(req) {
  const socketIp = req.socket.remoteAddress || '';
  if (!config.trustProxy) return socketIp;
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return chain.length ? chain[chain.length - 1] : socketIp;
}

async function checkLogin(email, password) {
  const u = await db.one('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  if (!u || !u.active || !verifyPassword(password, u.password_hash)) return null;
  return u;
}

const publicUser = (u) => u && ({
  id: u.id, role: u.role, email: u.email, phone: u.phone, first_name: u.first_name, last_name: u.last_name,
  must_change_password: u.must_change_password,
});

module.exports = {
  createSession, destroySession, loadUser, requireAuth, rateLimit, clientIp, checkLogin, publicUser,
  setOAuthStateCookie, clearOAuthStateCookie,
};
