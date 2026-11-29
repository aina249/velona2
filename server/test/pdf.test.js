'use strict';
// Tests unitaires des PDF (sans base ni réseau) : node test/pdf.test.js
const assert = require('assert');
const zlib = require('zlib');
const { Pdf, measure, wrap, encode } = require('../src/lib/pdf');
const { invoicePdf, menuPdf } = require('../src/lib/documents');

const results = [];
function test(name, fn) {
  try { fn(); results.push(['OK', name]); } catch (e) { results.push(['ÉCHEC', name, e.message]); }
}

// Contrôle structurel : xref, objets, longueurs de flux, pages ; renvoie le texte affiché
function check(buf) {
  const s = buf.toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4\n') && s.trimEnd().endsWith('%%EOF'), 'en-tête et fin');
  const startxref = parseInt(/startxref\n(\d+)\n%%EOF\s*$/.exec(s)[1], 10);
  assert.strictEqual(s.slice(startxref, startxref + 4), 'xref');
  const [, n, body] = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(s.slice(startxref));
  const entries = body.split('\n').filter(Boolean);
  assert.strictEqual(entries.length, Number(n));
  entries.slice(1).forEach((e, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, parseInt(e.slice(0, 10), 10)), `objet ${i + 1} mal placé`));
  let text = '';
  for (const m of s.matchAll(/<<([^]*?)\/Length (\d+) >>\nstream\n/g)) {
    const start = m.index + m[0].length; const len = Number(m[2]);
    assert.strictEqual(s.slice(start + len, start + len + 10), '\nendstream', 'longueur de flux');
    const data = zlib.inflateSync(buf.subarray(start, start + len));
    if (!m[1].includes('/Image')) {
      for (const t of data.toString('latin1').matchAll(/\((.*?)\) Tj/g)) {
        text += t[1].replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\([()\\])/g, '$1') + '\n';
      }
    }
  }
  const pages = (s.match(/\/Type \/Page /g) || []).length;
  assert.strictEqual(Number(/\/Count (\d+)/.exec(s)[1]), pages, 'nombre de pages');
  return { text, pages };
}

const settings = {
  cabinet: { name: 'Vélona', practitioner: 'Annick Tchuidjang', title: 'Nutritionniste', address: 'Ivandry, Antananarivo', whatsapp: '+261 38 00 000 00', email: 'contact@velona.test' },
  payment: { mvola: '034 00 000 00', orange_money: '', airtel_money: '', instructions: 'Indiquez votre nom en référence.' },
};
const client = { first_name: 'Hérilala', last_name: 'Rakotoarisoa', email: 'h@velona.test', phone: '034 11 111 11' };

test('Encodage WinAnsi : accents, guillemets, apostrophe typographique, espace fine', () => {
  assert.deepStrictEqual([...encode('éàçÉ«»’')], [0xe9, 0xe0, 0xe7, 0xc9, 0xab, 0xbb, 0x92]);
  assert.deepStrictEqual([...encode((12500).toLocaleString('fr-FR'))], [0x31, 0x32, 0xa0, 0x35, 0x30, 0x30], 'séparateur de milliers insécable');
  assert.strictEqual(encode('ŝ').toString('latin1'), 's', 'lettre hors Latin-1 → lettre de base');
});

test('Mesure et retour à la ligne', () => {
  assert.strictEqual(measure('i', 10), 2.22);
  assert.ok(measure('Bonjour', 10, true) > measure('Bonjour', 10));
  const lines = wrap('Poulet aux brèdes mafana et riz complet, sauce tomate légère', 120, 10);
  assert.ok(lines.length > 1 && lines.every((l) => measure(l, 10) <= 120));
  assert.ok(wrap('x'.repeat(200), 50, 10).every((l) => measure(l, 10) <= 50), 'mot trop long coupé');
});

test('Facture à régler : structure valide, texte, moyens de paiement', () => {
  const inv = { number: 'VEL-2026-0042', status: 'en_attente', issued_at: '2026-11-02T09:00:00Z', due_date: '2026-11-09', amount_mga: 350000, items: [{ label: 'Programme 60 jours', amount_mga: 300000 }, { label: 'Livraison', amount_mga: 50000 }] };
  const { text, pages } = check(invoicePdf(inv, client, settings));
  assert.strictEqual(pages, 1);
  for (const s of ['FACTURE', 'VEL-2026-0042', 'Hérilala Rakotoarisoa', 'Programme 60 jours', '350\xa0000 MGA', 'À régler', 'Comment régler', '034 00 000 00']) assert.ok(text.includes(s), `texte manquant : ${s}`);
  assert.ok(!text.includes('Orange Money'), 'moyen de paiement vide non affiché');
});

test('Facture payée : pas de bloc de paiement ; longue facture sur plusieurs pages', () => {
  const paid = { number: 'VEL-2026-0043', status: 'payee', paid_at: '2026-11-03T10:00:00Z', method: 'mvola', payment_ref: 'MP123', issued_at: '2026-11-02T09:00:00Z', amount_mga: 10000, items: [] , label: 'Bilan' };
  const t = check(invoicePdf(paid, client, settings)).text;
  assert.ok(t.includes('Total payé') && t.includes('MVola') && !t.includes('Comment régler'));
  const items = Array.from({ length: 40 }, (_, i) => ({ label: `Repas livré n° ${i + 1} — plat du jour avec une description assez longue pour passer à la ligne`, amount_mga: 15000 }));
  const long = check(invoicePdf({ ...paid, items, amount_mga: 600000 }, client, settings));
  assert.ok(long.pages >= 2, 'saut de page');
  assert.ok(long.text.includes('page 1/') && long.text.includes(`page ${long.pages}/${long.pages}`), 'pagination');
});

test('Menus de la semaine : jours, plats, mot d’Annick, « plat à définir »', () => {
  const meal = (name) => ({ name, description: 'Riche en fibres et en protéines, cuisson douce.', tags: ['sans gluten'] });
  const items = [
    { day: 0, slot: 'petit-dejeuner', meal: meal('Yaourt, mangue et cacahuètes') },
    { day: 0, slot: 'dejeuner', meal: meal('Romazava léger au zébu') },
    { day: 3, slot: 'diner', meal: null },
  ];
  const { text, pages } = check(menuPdf({ week_start: '2026-11-23', items, note: 'Buvez 1,5 L d’eau par jour.' }, client, settings));
  assert.strictEqual(pages, 1);
  for (const s of ['Menus de la semaine', 'lundi 23 novembre', 'Dimanche', 'Romazava léger au zébu', 'Plat à définir', 'sans gluten', 'Le mot de Annick', 'Buvez 1,5 L d\x92eau par jour.']) assert.ok(text.includes(s), `texte manquant : ${s}`);
});

test('Semaine complète (7 jours × 4 repas, descriptions longues) : une seule page', () => {
  const long = 'Légumes de saison, protéines maigres et féculents complets ; cuisson vapeur ou à l’étouffée, peu de sel, une cuillère d’huile.';
  const items = [];
  for (let day = 0; day < 7; day++) {
    for (const slot of ['petit-dejeuner', 'dejeuner', 'collation', 'diner']) items.push({ day, slot, meal: { name: `Plat ${day + 1} ${slot} au zébu, brèdes et riz complet`, description: long, tags: ['diabète', 'sans gluten'] } });
  }
  const { pages, text } = check(menuPdf({ week_start: '2026-11-23', items, note: long }, client, settings));
  assert.strictEqual(pages, 1, 'à afficher sur le frigo : une page');
  assert.ok(text.includes('Plat 7 diner'), 'dernier repas présent');
});

test('Image PNG avec transparence intégrée (logo + masque alpha)', () => {
  const pdf = new Pdf();
  const path = require('path');
  const logo = path.join(__dirname, '..', '..', 'client', 'static', 'symbol.png');
  pdf.image(logo, 40, 40, 30); pdf.image(logo, 80, 40, 30);
  const s = pdf.toBuffer().toString('latin1');
  assert.strictEqual((s.match(/\/Subtype \/Image/g) || []).length, 2, 'une image + son masque, intégrés une seule fois');
  assert.ok(/\/SMask \d+ 0 R/.test(s));
  check(pdf.toBuffer());
});

for (const r of results) console.log(r[0].padEnd(6), r[1], r[2] ? '→ ' + r[2] : '');
const failed = results.filter((r) => r[0] !== 'OK').length;
console.log(`\n${results.length - failed}/${results.length} tests réussis`);
process.exit(failed ? 1 : 0);
