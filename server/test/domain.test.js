'use strict';
// Tests unitaires des règles métier (sans base ni réseau) : node test/domain.test.js
const assert = require('assert');
const { deliveryCoverage, shopQty, itemDate } = require('../src/lib/domain');

const results = [];
function test(name, fn) {
  try { fn(); results.push(['OK', name]); } catch (e) { results.push(['ÉCHEC', name, e.message]); }
}

test('Livraisons lundi + jeudi : lun→mer puis jeu→dim', () => {
  assert.deepStrictEqual(deliveryCoverage(['jeudi', 'lundi']), [{ deliveryDay: 0, days: [0, 1, 2] }, { deliveryDay: 3, days: [3, 4, 5, 6] }]);
});

test('Un repas n’est jamais livré après le jour où il est mangé', () => {
  for (const days of [['mercredi'], ['mardi', 'vendredi'], ['samedi'], ['lundi', 'mercredi', 'vendredi'], ['dimanche']]) {
    const cov = deliveryCoverage(days);
    const all = cov.flatMap((c) => c.days);
    for (const c of cov) for (const d of c.days) assert.ok(d >= c.deliveryDay, `${days.join('+')} : jour ${d} livré le jour ${c.deliveryDay}`);
    // Chaque jour de la semaine est couvert exactement une fois (modulo 7)
    assert.deepStrictEqual(all.map((d) => d % 7).sort(), [0, 1, 2, 3, 4, 5, 6], `${days.join('+')} : semaine complète`);
  }
});

test('Seul le mercredi : la livraison couvre mercredi → mardi suivant', () => {
  assert.deepStrictEqual(deliveryCoverage(['mercredi']), [{ deliveryDay: 2, days: [2, 3, 4, 5, 6, 7, 8] }]);
});

test('Date du repas : champ date, sinon lundi de la livraison + jour', () => {
  assert.strictEqual(itemDate({ delivery_date: '2026-12-02' }, { day: 0, date: '2026-12-07' }), '2026-12-07');
  assert.strictEqual(itemDate({ delivery_date: '2026-12-03' }, { day: 5 }), '2026-12-05');
});

test('Liste de courses : pièces arrondies au-dessus, grammes à 0,1 près', () => {
  assert.strictEqual(shopQty(0.5, 'pièce'), 1);
  assert.strictEqual(shopQty(1.5, 'pièce'), 2);
  assert.strictEqual(shopQty(2, 'pièce'), 2);
  assert.strictEqual(shopQty(3.0000001, 'pièce'), 3);
  assert.strictEqual(shopQty(1030.04, 'g'), 1030);
  assert.strictEqual(shopQty(0.25, 'kg'), 0.3);
});

for (const r of results) console.log(r[0].padEnd(6), r[1], r[2] ? '→ ' + r[2] : '');
const failed = results.filter((r) => r[0] !== 'OK').length;
console.log(`\n${results.length - failed}/${results.length} tests réussis`);
process.exit(failed ? 1 : 0);
