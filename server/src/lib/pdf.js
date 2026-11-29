'use strict';
// Générateur PDF minimal, sans dépendance : pages A4, texte Helvetica (accents français via
// l'encodage WinAnsi), retour à la ligne, rectangles, traits, images PNG avec transparence.
// Coordonnées en points (1/72 pouce), origine en HAUT à gauche pour la mise en page.

const fs = require('fs');
const zlib = require('zlib');

// Chasses des polices standard du PDF (caractères 32 à 126, unités de 1/1000 du corps)
const W_REGULAR = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944,
  667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556,
  500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944,
  667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611,
  556, 778, 556, 556, 500, 389, 280, 389, 584];
if (W_REGULAR.length !== 95 || W_BOLD.length !== 95) throw new Error('Tables de chasse incomplètes');

// Unicode → WinAnsi (Windows-1252) pour la plage 0x80–0x9F
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89,
  0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96,
  0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
const SPECIAL_W = { 0x80: 556, 0x85: 1000, 0x8c: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000,
  0x9c: 944, 0xa0: 278, 0xa9: 737, 0xab: 556, 0xb0: 400, 0xb7: 278, 0xbb: 556, 0xc6: 1000, 0xe6: 889, 0xdf: 611, 0xd7: 584, 0xf7: 584 };

// Texte → octets WinAnsi. Espaces fines insécables (séparateur de milliers fr-FR) → insécable.
function encode(str) {
  const out = [];
  for (const ch of String(str == null ? '' : str).normalize('NFC')) {
    const c = ch.codePointAt(0);
    if (c === 0x202f || c === 0x2009 || c === 0xa0) out.push(0xa0);
    else if (c === 0x09 || c === 0x0a || c === 0x0d) out.push(0x20);
    else if (c >= 0x20 && c < 0x7f) out.push(c);
    else if (c >= 0xa0 && c <= 0xff) out.push(c);
    else if (CP1252[c]) out.push(CP1252[c]);
    else {
      const base = ch.normalize('NFD')[0].codePointAt(0); // lettre accentuée hors Latin-1 → lettre de base
      out.push(base >= 0x20 && base < 0x7f ? base : 0x3f);
    }
  }
  return Buffer.from(out);
}

function charWidth(b, bold) {
  const table = bold ? W_BOLD : W_REGULAR;
  if (b >= 32 && b <= 126) return table[b - 32];
  if (SPECIAL_W[b]) return b === 0x91 || b === 0x92 ? (bold ? 278 : 222) : b === 0x93 || b === 0x94 ? (bold ? 500 : 333) : SPECIAL_W[b];
  if (b >= 0xc0) { // lettres accentuées : chasse de la lettre de base
    const base = String.fromCharCode(b).normalize('NFD').charCodeAt(0);
    if (base >= 32 && base <= 126) return table[base - 32];
  }
  return 556;
}
const measure = (str, size, bold = false) => [...encode(str)].reduce((s, b) => s + charWidth(b, bold), 0) * size / 1000;

// Découpe en lignes tenant dans `width` (mots trop longs coupés)
function wrap(str, width, size, bold = false) {
  const lines = [];
  for (const para of String(str == null ? '' : str).split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, size, bold) <= width) { line = candidate; continue; }
      if (line) lines.push(line);
      let w = word;
      while (measure(w, size, bold) > width && w.length > 1) { // mot plus large que la colonne
        let cut = w.length - 1;
        while (cut > 1 && measure(w.slice(0, cut), size, bold) > width) cut--;
        lines.push(w.slice(0, cut)); w = w.slice(cut);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

const pdfString = (buf) => {
  let s = '(';
  for (const b of buf) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += '\\' + String.fromCharCode(b);
    else if (b < 32 || b > 126) s += '\\' + b.toString(8).padStart(3, '0');
    else s += String.fromCharCode(b);
  }
  return s + ')';
};
const num = (n) => (Math.round(n * 100) / 100).toString();
const rgb = (c) => c.map((v) => num(v / 255)).join(' ');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// ---------- PNG (8 bits, RGB ou RGBA, non entrelacé) → flux PDF ----------
function decodePng(file) {
  const b = fs.readFileSync(file);
  let i = 8; let w; let h; let type; const idat = [];
  while (i < b.length) {
    const len = b.readUInt32BE(i); const t = b.toString('ascii', i + 4, i + 8); const d = b.subarray(i + 8, i + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; if (d[8] !== 8 || d[12] !== 0) throw new Error('PNG non pris en charge'); }
    if (t === 'IDAT') idat.push(d);
    i += 12 + len;
  }
  const bpp = type === 6 ? 4 : type === 2 ? 3 : 0;
  if (!bpp) throw new Error('PNG non pris en charge');
  const raw = zlib.inflateSync(Buffer.concat(idat)); const stride = w * bpp; const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0; const up = y ? px[(y - 1) * stride + x] : 0; const c = y && x >= bpp ? px[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c; const pa = Math.abs(p - a); const pb = Math.abs(p - up); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      px[y * stride + x] = v & 255;
    }
  }
  const color = Buffer.alloc(w * h * 3); const alpha = bpp === 4 ? Buffer.alloc(w * h) : null;
  for (let p = 0; p < w * h; p++) {
    color[p * 3] = px[p * bpp]; color[p * 3 + 1] = px[p * bpp + 1]; color[p * 3 + 2] = px[p * bpp + 2];
    if (alpha) alpha[p] = px[p * bpp + 3];
  }
  return { w, h, color: zlib.deflateSync(color, { level: 9 }), alpha: alpha && zlib.deflateSync(alpha, { level: 9 }) };
}
const pngCache = new Map();
const loadPng = (file) => { if (!pngCache.has(file)) pngCache.set(file, decodePng(file)); return pngCache.get(file); };

class Pdf {
  constructor({ landscape = false, title = 'Document' } = {}) {
    this.W = landscape ? 841.89 : 595.28;
    this.H = landscape ? 595.28 : 841.89;
    this.title = title;
    this.pages = [];
    this.images = new Map(); // nom → données PNG
    this.addPage();
  }

  addPage() { this.page = []; this.pages.push(this.page); return this; }
  op(s) { this.page.push(s); }

  text(str, x, y, { size = 10, bold = false, color = '#2b2b28', align = 'left' } = {}) {
    const w = measure(str, size, bold);
    const tx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    this.op(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(hex(color))} rg ${num(tx)} ${num(this.H - y - size * 0.78)} Td ${pdfString(encode(str))} Tj ET`);
    return w;
  }

  // Paragraphe avec retour à la ligne ; renvoie la hauteur occupée
  paragraph(str, x, y, width, { size = 10, bold = false, color = '#2b2b28', lineHeight = 1.35, maxLines = Infinity, align = 'left' } = {}) {
    let lines = wrap(str, width, size, bold);
    if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
    lines.forEach((l, i) => this.text(l, align === 'right' ? x + width : x, y + i * size * lineHeight, { size, bold, color, align }));
    return lines.length * size * lineHeight;
  }

  static height(str, width, { size = 10, bold = false, lineHeight = 1.35, maxLines = Infinity } = {}) {
    return Math.min(wrap(str, width, size, bold).length, maxLines) * size * lineHeight;
  }

  rect(x, y, w, h, { fill = null, stroke = null, lineWidth = 0.75 } = {}) {
    const parts = [];
    if (fill) parts.push(`${rgb(hex(fill))} rg`);
    if (stroke) parts.push(`${rgb(hex(stroke))} RG ${num(lineWidth)} w`);
    parts.push(`${num(x)} ${num(this.H - y - h)} ${num(w)} ${num(h)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
    this.op(parts.join(' '));
  }

  line(x1, y1, x2, y2, { color = '#e8e2d6', width = 0.75 } = {}) {
    this.op(`${rgb(hex(color))} RG ${num(width)} w ${num(x1)} ${num(this.H - y1)} m ${num(x2)} ${num(this.H - y2)} l S`);
  }

  // Image PNG dessinée à la hauteur `h` (largeur proportionnelle) ; renvoie la largeur
  image(file, x, y, h) {
    const img = loadPng(file);
    let name = [...this.images.entries()].find(([, v]) => v === img);
    if (!name) { name = [`Im${this.images.size + 1}`, img]; this.images.set(name[0], img); }
    const w = h * img.w / img.h;
    this.op(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.H - y - h)} cm /${name[0]} Do Q`);
    return w;
  }

  toBuffer() {
    const objs = []; // contenu de chaque objet (index + 1 = numéro)
    const add = (content) => { objs.push(content); return objs.length; };
    const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')]);
    const catalog = add(null); const pagesObj = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const xobjects = [];
    for (const [name, img] of this.images) {
      const smask = img.alpha ? add(stream(`/Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, img.alpha)) : null;
      const id = add(stream(`/Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode${smask ? ` /SMask ${smask} 0 R` : ''}`, img.color));
      xobjects.push(`/${name} ${id} 0 R`);
    }
    const resources = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xobjects.length ? ` /XObject << ${xobjects.join(' ')} >>` : ''} >>`;
    const kids = this.pages.map((ops) => {
      const content = add(stream('/Filter /FlateDecode', zlib.deflateSync(Buffer.from(ops.join('\n'), 'latin1'))));
      return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${num(this.W)} ${num(this.H)}] /Resources ${resources} /Contents ${content} 0 R >>`);
    });
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const utf16 = (s) => `<FEFF${Buffer.from(s, 'utf16le').swap16().toString('hex').toUpperCase()}>`;
    const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
    const info = add(`<< /Title ${utf16(this.title)} /Producer (Velona) /CreationDate (D:${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z) >>`);

    const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
    let offset = chunks[0].length; const offsets = [];
    objs.forEach((o, i) => {
      offsets.push(offset);
      const body = Buffer.isBuffer(o) ? o : Buffer.from(o, 'latin1');
      const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
      chunks.push(chunk); offset += chunk.length;
    });
    const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
    chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`));
    return Buffer.concat(chunks);
  }
}

module.exports = { Pdf, measure, wrap, encode };
