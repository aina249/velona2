'use strict';
// Messagerie client ↔ Annick : lecture (avec accusés de lecture) et signalement en temps réel.
const { db } = require('./core');
const events = require('./events');

const LIMIT = 500;

// Messages d'une conversation vus par `viewer` ('client' ou 'admin').
// `afterId` : seulement les messages plus récents (chargement incrémental).
// Les messages de l'autre partie deviennent « lus » ; l'autre partie en est avertie.
async function list(clientId, viewer, afterId = null) {
  const fromOther = viewer === 'client' ? 'sender_id IS DISTINCT FROM client_id' : 'sender_id = client_id';
  const read = await db.many(`UPDATE messages SET read_at = now()
    WHERE client_id = $1 AND ${fromOther} AND read_at IS NULL RETURNING id`, [clientId]);
  if (read.length) events.conversation(clientId, 'read', { reader: viewer });
  // Côté client, les réponses automatiques ne sont pas « à moi » ; côté Annick, elles le sont.
  const mine = viewer === 'client' ? '(m.sender_id = m.client_id)' : '(m.sender_id IS DISTINCT FROM m.client_id)';
  const rows = await db.many(`SELECT * FROM (
      SELECT m.*, ${mine} AS mine FROM messages m
       WHERE m.client_id = $1 AND ($2::int IS NULL OR m.id > $2)
       ORDER BY m.created_at DESC, m.id DESC LIMIT ${LIMIT}
    ) last ORDER BY created_at, id`, [clientId, afterId]);
  return rows;
}

// À appeler après chaque nouveau message (client, Annick, réponse automatique, cuisine…)
function created(m) {
  events.conversation(m.client_id, 'message', { id: m.id, from: m.sender_id === m.client_id ? 'client' : 'admin' });
}

async function unreadForClient(clientId) {
  return (await db.one('SELECT count(*)::int AS n FROM messages WHERE client_id = $1 AND sender_id IS DISTINCT FROM client_id AND read_at IS NULL', [clientId])).n;
}
async function unreadForAdmin() {
  return (await db.one('SELECT count(*)::int AS n FROM messages WHERE sender_id = client_id AND read_at IS NULL')).n;
}

module.exports = { list, created, unreadForClient, unreadForAdmin };
