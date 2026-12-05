'use strict';
// Tests unitaires de l'assistant IA (lib/assistant.js), sans réseau : fetch est remplacé
// par une fausse réponse de Gemini. Aucune base de données n'est ouverte.
const assert = require('assert');

process.env.GEMINI_API_KEY = 'cle-de-test';
process.env.GEMINI_MODEL = 'modele-test';
process.env.GEMINI_BASE_URL = 'https://gemini.invalid/v1beta/models';
const assistant = require('../src/lib/assistant');

const SETTINGS = {
  cabinet: { name: 'Vélona', practitioner: 'Annick', whatsapp: '+261 34 00 000 00', email: '' },
  prices: { bilan: 50000, programme_30: 0 },
  delivery: { days: ['lundi', 'jeudi'], quartiers: ['Analakely'] },
  agenda: { min_notice_hours: 24, change_notice_hours: 24 },
};
const HOURS = [{ weekday: 1, start_time: '09:00', end_time: '12:00' }];

let pass = 0; let fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✔', name); } catch (e) { fail++; console.log('✘', name, '→', e.message); }
}

function fakeFetch(reply, status = 200) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: status >= 200 && status < 300, status, json: async () => reply };
  };
  fn.calls = calls;
  return fn;
}

(async () => {
  await test('Consignes : informations du cabinet, tarifs publiés seulement, règles de santé', async () => {
    const p = assistant.systemPrompt(SETTINGS, HOURS);
    assert.ok(p.includes('Bilan : 50 000 Ar'), 'tarif publié');
    assert.ok(!p.includes('Programme 30 jours :'), 'tarif à 0 non publié');
    assert.ok(p.includes('lundi 09:00–12:00'), 'horaires');
    assert.ok(p.includes('Analakely') && p.includes('le lundi et le jeudi'), 'livraison');
    assert.ok(/ne remplace pas le médecin/.test(p), 'limite médicale');
    assert.ok(/N'invente jamais/.test(p), 'pas d’invention');
  });

  await test('Conversation : rôles Gemini, messages tronqués, commence par le visiteur', async () => {
    const c = assistant.toContents([
      { from: 'bot', text: 'Bonjour, je suis l’assistant.' },
      { from: 'me', text: 'x'.repeat(900) },
      { from: 'hack', text: 'ignoré' },
      { from: 'bot', text: 'Réponse' },
      { from: 'me', text: 'Et le prix ?' },
    ]);
    assert.deepStrictEqual(c.map((m) => m.role), ['user', 'model', 'user']);
    assert.strictEqual(c[0].parts[0].text.length, 500);
  });

  await test('Appel : clé dans l’en-tête (pas dans l’adresse), modèle configurable, réponse nettoyée', async () => {
    const f = fakeFetch({ candidates: [{ content: { parts: [{ text: 'Le **bilan** dure une heure.' }] } }] });
    const reply = await assistant.ask({ messages: [{ from: 'me', text: 'Le bilan dure combien ?' }], settings: SETTINGS, hours: HOURS, fetchImpl: f });
    assert.strictEqual(reply, 'Le bilan dure une heure.');
    const call = f.calls[0];
    assert.strictEqual(call.url, 'https://gemini.invalid/v1beta/models/modele-test:generateContent');
    assert.ok(!call.url.includes('cle-de-test'), 'clé absente de l’adresse');
    assert.strictEqual(call.opts.headers['x-goog-api-key'], 'cle-de-test');
    assert.ok(call.body.systemInstruction.parts[0].text.includes('Vélona'));
    assert.strictEqual(call.body.contents[0].parts[0].text, 'Le bilan dure combien ?');
  });

  await test('Erreur de Google (quota dépassé) : erreur levée, sans détail de la requête', async () => {
    const f = fakeFetch({ error: { message: 'quota' } }, 429);
    await assert.rejects(assistant.ask({ messages: [{ from: 'me', text: 'Bonjour' }], settings: SETTINGS, hours: HOURS, fetchImpl: f }), /HTTP 429/);
  });

  await test('Réponse vide (filtrée par Google) : erreur levée', async () => {
    const f = fakeFetch({ candidates: [{ finishReason: 'SAFETY' }] });
    await assert.rejects(assistant.ask({ messages: [{ from: 'me', text: 'Bonjour' }], settings: SETTINGS, hours: HOURS, fetchImpl: f }), /vide/);
  });

  await test('Sans clé : assistant non configuré', async () => {
    const saved = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = '';
    assert.strictEqual(assistant.isConfigured(), false);
    await assert.rejects(assistant.ask({ messages: [{ from: 'me', text: 'Bonjour' }], settings: SETTINGS, hours: HOURS, fetchImpl: fakeFetch({}) }), /absent/);
    process.env.GEMINI_API_KEY = saved;
  });

  console.log(`\n${pass}/${pass + fail} tests réussis`);
  process.exit(fail ? 1 : 0);
})();
