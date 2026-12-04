'use strict';
// Liste d'attente des rendez-vous : quand un créneau se libère (annulation, report) ou que de
// nouveaux horaires sont ouverts, les clients inscrits sont prévenus (notification + e-mail).
// Premier arrivé, premier servi : le créneau reste réservable en ligne par tous.
const { db, config } = require('./core');
const { push } = require('./push');
const { notify } = require('./mailer');

const MIN_GAP_MINUTES = 60; // pas plus d'une alerte par heure et par client

const fmtWhen = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: config.timezone, dateStyle: 'full', timeStyle: 'short' }).format(new Date(d));

// startsAt : horaire libéré (Date ou ISO) ; absent = nouveaux horaires ouverts par Annick
async function notifyWaitlist(startsAt = null) {
  // Chargé ici pour éviter une dépendance circulaire (routes/public charge déjà lib/)
  const { availableSlots } = require('../routes/public');
  const slots = await availableSlots();
  if (!slots.length) return 0;
  if (startsAt) {
    const iso = new Date(startsAt).toISOString();
    if (!slots.some((s) => s.starts_at === iso)) return 0; // trop proche, passé ou déjà repris
  }
  const rows = await db.many(`UPDATE waitlist w SET notified_at = now() FROM users u
    WHERE u.id = w.client_id AND u.active
      AND (w.notified_at IS NULL OR w.notified_at < now() - ($1 || ' minutes')::interval)
    RETURNING w.client_id, u.email, u.first_name`, [String(MIN_GAP_MINUTES)]);
  const what = startsAt ? `Un créneau vient de se libérer : ${fmtWhen(startsAt)}.` : 'De nouveaux créneaux de rendez-vous sont ouverts.';
  for (const r of rows) {
    push(r.client_id, { title: 'Un créneau est disponible', body: 'Réservez-le vite dans votre espace Vélona.', url: '/app/rdv', tag: 'liste-attente' });
    notify(r.email, 'Un créneau de rendez-vous est disponible',
      `Bonjour ${r.first_name},\n\n${what}\nVous êtes sur la liste d'attente : réservez-le dès maintenant dans votre espace (premier arrivé, premier servi).\n${config.appUrl}/app/rdv\n\nAnnick`);
  }
  return rows.length;
}

// Ne bloque jamais la requête qui libère le créneau
function slotFreed(startsAt) {
  notifyWaitlist(startsAt).catch((e) => console.error('[liste d\'attente]', e.message));
}

module.exports = { notifyWaitlist, slotFreed };
