'use strict';
// Temps réel par Server-Sent Events (sans dépendance).
// Les événements ne transportent jamais de contenu : seulement « quelque chose a changé dans la
// conversation n° X ». L'interface va chercher le détail par les routes habituelles, qui
// vérifient les droits. Les données de santé ne transitent donc pas par ce canal.

const { db, sha256 } = require('./core');

const HEARTBEAT_MS = 25000; // garde la connexion ouverte derrière les proxys, revérifie la session
const MAX_PER_USER = 8; // onglets / appareils ouverts simultanément
const conns = new Set(); // { res, userId, role, tokenHash, timer }

function write(c, event, data) {
  try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch (_) { close(c); }
}

function close(c) {
  if (!conns.delete(c)) return;
  clearInterval(c.timer);
  try { c.res.end(); } catch (_) { /* déjà fermée */ }
}

// Ouvre le flux pour l'utilisateur connecté (route GET /api/events)
function open(req, res) {
  const tokenHash = sha256(req.cookies.vsid || '');
  const mine = [...conns].filter((c) => c.userId === req.user.id);
  if (mine.length >= MAX_PER_USER) close(mine[0]); // le plus ancien laisse sa place
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // Nginx : pas de mise en tampon
  });
  res.write('retry: 5000\n\n');
  const c = { res, userId: req.user.id, role: req.user.role, tokenHash };
  // Battement régulier : maintient la connexion et coupe le flux si la session a été révoquée
  // (déconnexion, changement ou réinitialisation du mot de passe, compte désactivé).
  c.timer = setInterval(async () => {
    try {
      const ok = await db.one(`SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`, [c.tokenHash]);
      if (!ok) return close(c);
      c.res.write(': ping\n\n');
    } catch (_) { /* base momentanément indisponible : on réessaie au prochain battement */ }
  }, HEARTBEAT_MS);
  c.timer.unref();
  conns.add(c);
  write(c, 'ready', { at: Date.now() });
  req.on('close', () => close(c));
}

// Diffuse un événement concernant la conversation d'un client : au client et à l'équipe (admins)
function conversation(clientId, event, data = {}) {
  const payload = { client_id: clientId, ...data };
  for (const c of conns) if (c.userId === clientId || c.role === 'admin') write(c, event, payload);
}

// Ferme tout de suite les flux d'un utilisateur (compte supprimé)
function disconnectUser(userId) {
  for (const c of [...conns]) if (c.userId === userId) close(c);
}

const stats = () => ({ connections: conns.size });

module.exports = { open, conversation, disconnectUser, stats };
