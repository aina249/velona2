'use strict';
// Rendez-vous : règles de modification (report, annulation), report effectif et fichier agenda (.ics)
const { db, config } = require('./core');
const { HttpError } = require('./http');
const video = require('./video');

const fmtWhen = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: config.timezone, dateStyle: 'full', timeStyle: 'short' }).format(new Date(d));
const KIND_LABEL = { bilan: 'Bilan nutritionnel', suivi: 'Consultation de suivi' };

// Ce que le client peut encore faire sur ce rendez-vous
function policy(appt, agenda, now = Date.now()) {
  const noticeH = agenda.change_notice_hours ?? 12;
  const max = agenda.max_reschedules ?? 2;
  const deadline = new Date(new Date(appt.starts_at).getTime() - noticeH * 3600000);
  const open = appt.status === 'confirme' && now < deadline.getTime();
  const left = Math.max(0, max - (appt.reschedule_count || 0));
  return { change_deadline: deadline.toISOString(), can_cancel: open, can_reschedule: open && left > 0, reschedules_left: left };
}

// Déplace un rendez-vous confirmé. Le contrôle « l'horaire n'a pas changé entre-temps » et l'index
// unique sur le créneau évitent qu'un report et une réservation simultanés prennent la même place.
async function reschedule(appt, startsAt, format) {
  let row;
  try {
    row = await db.one(`UPDATE appointments SET starts_at = $2, format = $3, rescheduled_from = starts_at,
        reschedule_count = reschedule_count + 1, reminder_sent = false, visio_push_sent = false,
        video_room = NULL, video_url = NULL
      WHERE id = $1 AND status = 'confirme' AND starts_at = $4 RETURNING *`,
    [appt.id, startsAt, format || appt.format, appt.starts_at]);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'Ce créneau vient d\'être pris. Choisissez-en un autre.');
    throw e;
  }
  if (!row) throw new HttpError(409, 'Ce rendez-vous a été modifié entre-temps. Rechargez la page.');
  video.deleteRoom(appt.video_room); // l'ancienne salle expirait à l'ancien horaire
  return row;
}

// ---------- Fichier agenda (RFC 5545) ----------
const icsText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Lignes limitées à 75 octets (UTF-8), suite précédée d'une espace
function fold(line) {
  const out = []; let cur = ''; let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function ics(appt, cabinet) {
  const start = new Date(appt.starts_at);
  const end = new Date(start.getTime() + (appt.duration_min || 60) * 60000);
  const host = new URL(config.appUrl).hostname;
  const visio = appt.format === 'visio';
  const link = visio ? video.joinLink(appt.id) : `${config.appUrl.replace(/\/$/, '')}/app/rdv`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Velona//Rendez-vous//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:rdv-${appt.id}@${host}`,
    // Le numéro de séquence fait remplacer l'événement déjà importé après un report
    `SEQUENCE:${appt.reschedule_count || 0}`,
    `DTSTAMP:${icsDate(Date.now())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`Vélona · ${KIND_LABEL[appt.kind] || 'Rendez-vous'}${visio ? ' (visio)' : ''}`)}`,
    `LOCATION:${icsText(visio ? 'En visio depuis votre espace Vélona' : cabinet.address || cabinet.name || 'Cabinet Vélona')}`,
    `DESCRIPTION:${icsText(`${visio ? `La salle ouvre ${video.OPEN_BEFORE_MIN} minutes avant : ${link}` : `Détails et modifications : ${link}`}\nConseils en nutrition et hygiène de vie, ne remplace pas un avis médical.`)}`,
    `URL:${link}`,
    `STATUS:${appt.status === 'annule' ? 'CANCELLED' : 'CONFIRMED'}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT1H', `DESCRIPTION:${icsText('Rendez-vous Vélona dans une heure')}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

module.exports = { policy, reschedule, ics, fmtWhen, KIND_LABEL };
