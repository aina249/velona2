'use strict';
// Documents PDF de Vélona : facture et menus de la semaine
const fs = require('fs');
const path = require('path');
const { config, addDays } = require('./core');
const { Pdf, measure } = require('./pdf');

const C = { green: '#1f6b4f', greenSoft: '#e3eee7', terra: '#a84f28', terraSoft: '#f6e3d8', ink: '#2b2b28', ink2: '#4a4843', muted: '#6b675f',
  line: '#e8e2d6', cream: '#faf7f2', warnSoft: '#fdf1d8', warn: '#8a5a00', infoSoft: '#e8f0fa', info: '#1a5ca8' };
const M = 42; // marge
const LEGAL = 'Conseils en nutrition et hygiène de vie, ne remplace pas un avis médical.';
const SLOT_ORDER = [['petit-dejeuner', 'Petit-déjeuner'], ['dejeuner', 'Déjeuner'], ['collation', 'Collation'], ['diner', 'Dîner']];
const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const PAY_METHODS = { mvola: 'MVola', orange_money: 'Orange Money', airtel_money: 'Airtel Money', especes: 'Espèces', virement: 'Virement' };

const mga = (n) => `${Number(n || 0).toLocaleString('fr-FR')} MGA`;
const fmt = (d, opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: config.timezone, ...opts }).format(new Date(d));
const longDate = (d) => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' });
// Date « AAAA-MM-JJ » (sans heure) affichée telle quelle
const dayDate = (s, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...opts }).format(new Date(`${s}T12:00:00Z`));

// Logo : fichiers servis par l'application (compilés) ou sources du client
function asset(name) {
  for (const dir of [config.publicDir, path.join(__dirname, '..', '..', '..', 'client', 'static')]) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

// En-tête commun : logo à gauche, coordonnées du cabinet à droite ; renvoie le y sous l'en-tête.
// compact : logo plus petit et coordonnées sur deux lignes (menus en paysage).
function header(pdf, cabinet, { compact = false } = {}) {
  const logoH = compact ? 28 : 34;
  let x = M;
  try {
    const sym = asset('symbol.png'); const word = asset('wordmark.png');
    if (sym) x += pdf.image(sym, x, M, logoH) + 8;
    if (word) pdf.image(word, x, M + logoH * 0.18, logoH * 0.65);
    if (!sym && !word) pdf.text('Vélona', M, M + 6, { size: 20, bold: true, color: C.green });
  } catch (_) { pdf.text('Vélona', M, M + 6, { size: 20, bold: true, color: C.green }); }
  const right = pdf.W - M;
  const contact = [cabinet.phone, cabinet.whatsapp && cabinet.whatsapp !== cabinet.phone ? `WhatsApp ${cabinet.whatsapp}` : ''].filter(Boolean).join(' · ');
  const lines = (compact
    ? [[`${cabinet.practitioner || ''}${cabinet.title ? ` · ${cabinet.title}` : ''}`, true], [[cabinet.address || cabinet.city, contact, cabinet.email].filter(Boolean).join(' · '), false]]
    : [[`${cabinet.practitioner || ''}${cabinet.title ? ` · ${cabinet.title}` : ''}`, true], [cabinet.address || cabinet.city || '', false], [contact, false], [cabinet.email || '', false]]
  ).filter(([t]) => t);
  lines.forEach(([t, b], i) => pdf.text(t, right, M + i * 11.5, { size: b ? 9.5 : 8.5, bold: b, color: b ? C.ink : C.muted, align: 'right' }));
  const y = Math.max(M + logoH + 8, M + lines.length * 11.5 + 6);
  pdf.line(M, y, right, y, { color: C.green, width: 1.2 });
  return y + (compact ? 14 : 18);
}

// Pied de page sur chaque page : mention légale et pagination
function footers(pdf, label) {
  const n = pdf.pages.length;
  pdf.pages.forEach((page, i) => {
    pdf.page = page;
    const y = pdf.H - M + 10;
    pdf.line(M, y - 8, pdf.W - M, y - 8);
    pdf.text(`Vélona · Nutrition & hygiène de vie — ${LEGAL}`, M, y, { size: 7.5, color: C.muted });
    pdf.text(`${label} · page ${i + 1}/${n}`, pdf.W - M, y, { size: 7.5, color: C.muted, align: 'right' });
  });
}

// ---------- Facture ----------
function invoicePdf(inv, client, settings) {
  const pdf = new Pdf({ title: `Facture ${inv.number}` });
  const { cabinet, payment } = settings;
  const right = pdf.W - M; const width = right - M;
  let y = header(pdf, cabinet);

  pdf.text('FACTURE', M, y, { size: 22, bold: true, color: C.green });
  pdf.text(inv.number, M, y + 28, { size: 11, bold: true, color: C.ink });
  pdf.text(`Émise le ${longDate(inv.issued_at)}`, right, y + 2, { size: 9.5, color: C.ink2, align: 'right' });
  if (inv.due_date) pdf.text(`Échéance : ${dayDate(inv.due_date, { day: 'numeric', month: 'long', year: 'numeric' })}`, right, y + 15, { size: 9.5, color: C.ink2, align: 'right' });

  // Statut
  const status = {
    payee: [`Payée le ${inv.paid_at ? longDate(inv.paid_at) : '—'}${inv.method ? ` · ${PAY_METHODS[inv.method] || inv.method}` : ''}${inv.payment_ref ? ` · réf. ${inv.payment_ref}` : ''}`, C.greenSoft, C.green],
    en_attente: ['À régler', C.warnSoft, C.warn],
    declaree: ['Paiement déclaré, en cours de vérification', C.infoSoft, C.info],
    annulee: ['Facture annulée', '#efece6', C.muted],
  }[inv.status] || [inv.status, '#efece6', C.muted];
  const sw = Math.min(width / 2, measure(status[0], 9, true) + 20);
  pdf.rect(right - sw, y + 30, sw, 20, { fill: status[1] });
  pdf.text(status[0], right - sw / 2, y + 36, { size: 9, bold: true, color: status[2], align: 'center' });
  y += 72;

  // Client
  pdf.rect(M, y, width / 2, 62, { fill: C.cream });
  pdf.text('FACTURÉ À', M + 12, y + 10, { size: 7.5, bold: true, color: C.muted });
  pdf.text(`${client.first_name} ${client.last_name}`, M + 12, y + 24, { size: 11, bold: true });
  pdf.text([client.email, client.phone].filter(Boolean).join(' · '), M + 12, y + 41, { size: 8.5, color: C.ink2 });
  y += 84;

  // Lignes
  const items = inv.items && inv.items.length ? inv.items : [{ label: inv.label, amount_mga: inv.amount_mga }];
  const amountW = 120; const labelW = width - amountW - 24;
  pdf.rect(M, y, width, 24, { fill: C.greenSoft });
  pdf.text('Désignation', M + 12, y + 8, { size: 9, bold: true, color: C.green });
  pdf.text('Montant', right - 12, y + 8, { size: 9, bold: true, color: C.green, align: 'right' });
  y += 24;
  for (const it of items) {
    const h = Math.max(Pdf.height(it.label, labelW, { size: 10 }), 13.5) + 16;
    if (y + h > pdf.H - 170) { pdf.addPage(); y = M; }
    pdf.paragraph(it.label, M + 12, y + 8, labelW, { size: 10 });
    pdf.text(mga(it.amount_mga), right - 12, y + 8, { size: 10, align: 'right' });
    y += h;
    pdf.line(M, y, right, y);
  }
  y += 10;
  pdf.rect(right - 240, y, 240, 32, { fill: C.green });
  pdf.text(inv.status === 'payee' ? 'Total payé' : inv.status === 'annulee' ? 'Total (annulé)' : 'Total à régler', right - 228, y + 11, { size: 10, bold: true, color: '#ffffff' });
  pdf.text(mga(inv.amount_mga), right - 12, y + 9.5, { size: 13, bold: true, color: '#ffffff', align: 'right' });
  pdf.text('Montants en ariary (MGA).', M, y + 11, { size: 8.5, color: C.muted });
  y += 54;

  // Moyens de paiement (facture à régler)
  if (inv.status === 'en_attente') {
    const ways = [['MVola', payment.mvola], ['Orange Money', payment.orange_money], ['Airtel Money', payment.airtel_money]].filter(([, n]) => n);
    const note = `${payment.instructions || ''} Référence à indiquer : ${inv.number}. Après le paiement, touchez « J'ai payé » dans votre espace Vélona.`.trim();
    const boxH = 34 + ways.length * 15 + Pdf.height(note, width - 24, { size: 9 }) + 8;
    if (y + boxH > pdf.H - 70) { pdf.addPage(); y = M; }
    pdf.rect(M, y, width, boxH, { fill: C.terraSoft });
    pdf.text('Comment régler', M + 12, y + 12, { size: 10.5, bold: true, color: C.terra });
    let yy = y + 32;
    for (const [n, v] of ways) { pdf.text(`${n} :`, M + 12, yy, { size: 9.5, bold: true }); pdf.text(v, M + 100, yy, { size: 9.5 }); yy += 15; }
    pdf.paragraph(note, M + 12, yy + 2, width - 24, { size: 9, color: C.ink2 });
  }

  footers(pdf, `Facture ${inv.number}`);
  return pdf.toBuffer();
}

// ---------- Menus de la semaine (A4 paysage) ----------
// Niveaux de détail essayés dans l'ordre jusqu'à tenir sur une page (pour l'afficher sur le frigo) :
// 0 = description sur 2 lignes, 1 = sur 1 ligne, 2 = sans description.
const DETAIL = [{ desc: 2 }, { desc: 1 }, { desc: 0 }];

function drawMenu(menu, client, settings, detail) {
  const pdf = new Pdf({ landscape: true, title: `Menus de la semaine du ${dayDate(menu.week_start, { day: 'numeric', month: 'long', year: 'numeric' })}` });
  const right = pdf.W - M; const width = right - M; const bottom = pdf.H - M - 22;
  let y = header(pdf, settings.cabinet, { compact: true });
  const end = addDays(menu.week_start, 6);
  pdf.text('Menus de la semaine', M, y, { size: 18, bold: true, color: C.green });
  pdf.text(`du ${dayDate(menu.week_start)} au ${dayDate(end, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`, M, y + 23, { size: 10, color: C.ink2 });
  pdf.text(`Préparés par ${settings.cabinet.practitioner || 'Annick'}`, right, y + 3, { size: 9, color: C.muted, align: 'right' });
  pdf.text(`pour ${client.first_name} ${client.last_name}`, right, y + 16, { size: 10, bold: true, color: C.ink, align: 'right' });
  y += 44;

  const used = SLOT_ORDER.filter(([k]) => menu.items.some((i) => i.slot === k));
  const slots = used.length ? used : SLOT_ORDER;
  const dayW = 84; const colW = (width - dayW) / slots.length; const pad = 7; const w = colW - pad * 2;
  const cellOf = (d, slot) => menu.items.filter((i) => i.day === d && i.slot === slot);
  const NAME = { size: 9, bold: true, lineHeight: 1.22, maxLines: 3 };
  const DESC = { size: 7.5, lineHeight: 1.28, maxLines: detail.desc };
  // Hauteur d'un plat : nom + description (selon le niveau de détail) + étiquettes
  const blockH = (it) => {
    if (!it.meal) return 11;
    let h = Pdf.height(it.meal.name, w, NAME);
    if (it.meal.description && detail.desc) h += Pdf.height(it.meal.description, w, DESC) + 1;
    if (it.meal.tags && it.meal.tags.length) h += 10;
    return h;
  };
  const drawHead = () => {
    pdf.rect(M, y, width, 20, { fill: C.green });
    slots.forEach(([, label], k) => pdf.text(label, M + dayW + k * colW + pad, y + 6, { size: 9, bold: true, color: '#ffffff' }));
    y += 20;
  };
  drawHead();
  for (let d = 0; d < 7; d++) {
    const content = Math.max(0, ...slots.map(([k]) => cellOf(d, k).reduce((sum, it, i) => sum + blockH(it) + (i ? 5 : 0), 0)));
    const rowH = Math.max(28, content) + pad * 2;
    if (y + rowH > bottom) { pdf.addPage(); y = M; drawHead(); }
    if (d % 2) pdf.rect(M, y, width, rowH, { fill: C.cream });
    pdf.text(DAYS[d], M + pad, y + pad, { size: 9.5, bold: true, color: C.green });
    pdf.text(dayDate(addDays(menu.week_start, d), { day: 'numeric', month: 'short' }), M + pad, y + pad + 13, { size: 8, color: C.muted });
    slots.forEach(([k], c) => {
      let yy = y + pad; const x = M + dayW + c * colW + pad;
      cellOf(d, k).forEach((it, i) => {
        if (i) yy += 5;
        if (!it.meal) { pdf.text('Plat à définir', x, yy, { size: 9, color: C.muted }); yy += 11; return; }
        yy += pdf.paragraph(it.meal.name, x, yy, w, { ...NAME, color: C.ink });
        if (it.meal.description && detail.desc) yy += pdf.paragraph(it.meal.description, x, yy + 1, w, { ...DESC, color: C.muted }) + 1;
        if (it.meal.tags && it.meal.tags.length) { pdf.text(it.meal.tags.join(' · '), x, yy + 1, { size: 7, bold: true, color: C.terra }); yy += 10; }
      });
    });
    pdf.line(M, y + rowH, right, y + rowH);
    y += rowH;
  }
  if (menu.note) {
    const h = Pdf.height(menu.note, width - 24, { size: 9 }) + 28;
    if (y + 10 + h > bottom) { pdf.addPage(); y = M; }
    y += 10;
    pdf.rect(M, y, width, h, { fill: C.greenSoft });
    pdf.text(`Le mot de ${(settings.cabinet.practitioner || 'Annick').split(' ')[0]}`, M + 12, y + 9, { size: 9, bold: true, color: C.green });
    pdf.paragraph(menu.note, M + 12, y + 23, width - 24, { size: 9, color: C.ink2 });
  }
  return pdf;
}

function menuPdf(menu, client, settings) {
  let pdf;
  for (const detail of DETAIL) {
    pdf = drawMenu(menu, client, settings, detail);
    if (pdf.pages.length === 1) break;
  }
  footers(pdf, `Menus · semaine du ${dayDate(menu.week_start, { day: 'numeric', month: 'short' })}`);
  return pdf.toBuffer();
}

function sendPdf(res, buf, filename) {
  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.-]/g, '-')}"`,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}

module.exports = { invoicePdf, menuPdf, sendPdf };
