'use strict';
// Temps réel : flux d'événements, indicateur « en train d'écrire », compteurs de non-lus
const { v } = require('../lib/core');
const { HttpError } = require('../lib/http');
const { requireAuth, rateLimit } = require('../lib/auth');
const events = require('../lib/events');
const messages = require('../lib/messages');

const client = requireAuth('client');
const admin = requireAuth('admin');

module.exports = (r) => {
  r.get('/api/events', requireAuth('client', 'admin'), async (req, res) => { events.open(req, res); });

  r.post('/api/me/typing', client, async (req) => {
    rateLimit('typing:' + req.user.id, 40, 60000);
    events.conversation(req.user.id, 'typing', { who: 'client' });
    return { ok: true };
  });
  r.post('/api/admin/clients/:id/typing', admin, async (req) => {
    rateLimit('typing:' + req.user.id, 40, 60000);
    const id = v.id(req.params.id);
    if (!id) throw new HttpError(400, 'Client invalide');
    events.conversation(id, 'typing', { who: 'admin' });
    return { ok: true };
  });

  r.get('/api/me/messages/unread', client, async (req) => ({ unread: await messages.unreadForClient(req.user.id) }));
  r.get('/api/admin/messages/unread', admin, async () => ({ unread: await messages.unreadForAdmin() }));
};
