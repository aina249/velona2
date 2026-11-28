'use strict';
// Visio intégrée avec Daily (https://docs.daily.co/reference/rest-api).
// Une salle privée est créée à la première ouverture d'un rendez-vous en visio,
// puis chaque participant reçoit un jeton nominatif valable pendant le créneau.
// La clé API reste côté serveur ; le navigateur ne reçoit que l'URL de la salle et son jeton.

const crypto = require('crypto');
const { config, db } = require('./core');
const { HttpError } = require('./http');

const API = 'https://api.daily.co/v1';
const OPEN_BEFORE_MIN = 15; // la salle ouvre 15 min avant le rendez-vous
const CLOSE_AFTER_MIN = 30; // et reste accessible 30 min après la fin prévue

function isConfigured() {
  return Boolean(config.daily.apiKey && config.daily.domain);
}

// Origine des salles (ex. https://velona.daily.co), utilisée par la CSP et la Permissions-Policy
function videoOrigin() {
  return config.daily.domain ? `https://${config.daily.domain}.daily.co` : null;
}

async function dailyRequest(method, path, body) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${config.daily.apiKey}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    throw new HttpError(502, 'Le service de visio ne répond pas. Réessayez dans un instant.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (method === 'DELETE' && res.status === 404) return {};
    console.error(`[visio] Daily ${method} ${path} → ${res.status}`, data.error || '', data.info || '');
    throw new HttpError(502, 'Le service de visio est indisponible. Réessayez dans un instant.');
  }
  return data;
}

// Fenêtre d'accès (en secondes Unix) d'un rendez-vous
function accessWindow(appt) {
  const start = new Date(appt.starts_at).getTime();
  const end = start + (appt.duration_min || 60) * 60000;
  return {
    opensAt: new Date(start - OPEN_BEFORE_MIN * 60000),
    closesAt: new Date(end + CLOSE_AFTER_MIN * 60000),
  };
}

function checkJoinable(appt, now = Date.now()) {
  if (!appt) throw new HttpError(404, 'Rendez-vous introuvable');
  if (appt.format !== 'visio') throw new HttpError(400, 'Ce rendez-vous a lieu au cabinet');
  if (appt.status !== 'confirme') throw new HttpError(400, 'Ce rendez-vous n\'est plus actif');
  const { opensAt, closesAt } = accessWindow(appt);
  if (now < opensAt.getTime()) {
    throw new HttpError(425, `La salle ouvrira ${OPEN_BEFORE_MIN} minutes avant le rendez-vous.`, { opens_at: opensAt.toISOString() });
  }
  if (now > closesAt.getTime()) throw new HttpError(410, 'Ce rendez-vous est terminé');
  if (!isConfigured()) throw new HttpError(503, 'La visio n\'est pas encore configurée. Contactez Annick via la messagerie.');
}

// Crée la salle Daily du rendez-vous si besoin (une seule, même si deux personnes arrivent en même temps)
async function ensureRoom(appt) {
  if (appt.video_room) return { name: appt.video_room, url: appt.video_url };
  const { closesAt } = accessWindow(appt);
  const name = `velona-${appt.id}-${crypto.randomBytes(6).toString('hex')}`;
  const room = await dailyRequest('POST', '/rooms', {
    name,
    privacy: 'private',
    properties: {
      exp: Math.floor(closesAt.getTime() / 1000),
      eject_at_room_exp: true,
      max_participants: 4,
      enable_prejoin_ui: true,
      enable_chat: true,
      enable_screenshare: true,
      enable_recording: false,
      lang: 'fr',
    },
  });
  const saved = await db.one(`UPDATE appointments SET video_room = $1, video_url = $2
    WHERE id = $3 AND video_room IS NULL RETURNING video_room, video_url`, [room.name, room.url, appt.id]);
  if (saved) return { name: saved.video_room, url: saved.video_url };
  // Quelqu'un a créé la salle juste avant nous : on supprime la nôtre et on garde la sienne.
  deleteRoom(room.name);
  const row = await db.one('SELECT video_room, video_url FROM appointments WHERE id = $1', [appt.id]);
  return { name: row.video_room, url: row.video_url };
}

// Renvoie l'adresse à charger dans l'iframe pour ce participant
async function joinAppointment(appt, user, { owner = false } = {}) {
  checkJoinable(appt);
  const room = await ensureRoom(appt);
  const { closesAt } = accessWindow(appt);
  const { token } = await dailyRequest('POST', '/meeting-tokens', {
    properties: {
      room_name: room.name,
      user_name: `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Participant',
      user_id: String(user.id),
      is_owner: owner,
      exp: Math.floor(closesAt.getTime() / 1000),
      lang: 'fr',
    },
  });
  const url = new URL(room.url);
  if (url.origin !== videoOrigin()) throw new HttpError(502, 'Salle de visio inattendue');
  url.searchParams.set('t', token);
  return { url: url.toString(), closes_at: closesAt.toISOString() };
}

// Suppression sans bloquer (rendez-vous annulé) : la salle expire de toute façon d'elle-même
function deleteRoom(name) {
  if (!name || !isConfigured()) return;
  dailyRequest('DELETE', `/rooms/${encodeURIComponent(name)}`).catch((e) => console.error('[visio]', e.message));
}

// Lien à mettre dans les e-mails : page Vélona qui ouvre la salle (pas l'adresse Daily, qui exige un jeton)
function joinLink(apptId) {
  return `${config.appUrl.replace(/\/$/, '')}/app/visio/${apptId}`;
}

module.exports = { isConfigured, videoOrigin, joinAppointment, deleteRoom, checkJoinable, accessWindow, joinLink, OPEN_BEFORE_MIN };
