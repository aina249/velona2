'use strict';
// Lance toute la suite de tests sur une base DÉDIÉE, jamais sur la base de travail :
//   1. migrations + données de démonstration dans TEST_DATABASE_URL,
//   2. serveur de test sur TEST_PORT (3101 par défaut), sans e-mail réel ni visio Daily,
//   3. tests de bout en bout (api.test.js) puis tests unitaires (visio, push, PDF).
//
// Prérequis (une seule fois) : créer une base vide pour les tests, par exemple
//   createdb -U postgres -O velona velona_test
// puis ajouter dans server/.env :
//   TEST_DATABASE_URL=postgres://velona:MOT_DE_PASSE@127.0.0.1:5433/velona_test
// Lancement : npm test
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readEnvFile } = require('./env');

const ROOT = path.join(__dirname, '..');
const fileEnv = readEnvFile();
const TEST_DB = process.env.TEST_DATABASE_URL || fileEnv.TEST_DATABASE_URL || '';
const WORK_DB = process.env.DATABASE_URL || fileEnv.DATABASE_URL || '';
const PORT = process.env.TEST_PORT || fileEnv.TEST_PORT || '3101';
const BASE = `http://localhost:${PORT}`;

function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

// Compare deux adresses de base sans tenir compte du mot de passe
function sameDatabase(a, b) {
  try {
    const x = new URL(a); const y = new URL(b);
    return x.hostname === y.hostname && (x.port || '5432') === (y.port || '5432') && x.pathname === y.pathname;
  } catch (_) { return a === b; }
}

if (!TEST_DB) {
  stop('TEST_DATABASE_URL n\'est pas défini.\n' +
    'Créez une base vide pour les tests (ex. « createdb -U postgres -O velona velona_test »)\n' +
    'puis ajoutez TEST_DATABASE_URL=postgres://… dans server/.env.');
}
if (WORK_DB && sameDatabase(TEST_DB, WORK_DB)) {
  stop('TEST_DATABASE_URL désigne la même base que DATABASE_URL : les tests ajouteraient des comptes\n' +
    'et des données dans votre base de travail. Utilisez une base séparée (ex. velona_test).');
}

const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'velona-test-uploads-'));
// Variables communes : base de test, aucun e-mail réel, pas de visio Daily (aucun appel externe)
const env = {
  ...process.env,
  DATABASE_URL: TEST_DB,
  TEST_DATABASE_URL: TEST_DB,
  PORT,
  BASE,
  APP_URL: BASE,
  COOKIE_SECURE: 'false',
  SMTP_URL: '',
  DAILY_API_KEY: '',
  DAILY_DOMAIN: '',
  GEMINI_API_KEY: '', // assistant IA : jamais d'appel réel à Google pendant les tests
  UPLOADS_DIR: uploads,
};

function run(file, args = []) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [file, ...args], { cwd: ROOT, env, stdio: 'inherit' });
    p.on('exit', (code) => resolve(code || 0));
  });
}

async function waitForServer(server) {
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) return false;
    try { if ((await fetch(`${BASE}/api/health`)).ok) return true; } catch (_) { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

(async () => {
  console.log(`Base de test : ${new URL(TEST_DB).pathname.slice(1)} · serveur de test : ${BASE}\n`);
  if (await run('src/migrate.js')) stop('Échec des migrations sur la base de test.');
  if (await run('src/seed.js', ['--admin', '--meals', '--hours', '--kitchen', '--demo'])) stop('Échec du seed de la base de test.');

  const server = spawn(process.execPath, ['src/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'inherit'] });
  let code = 1;
  try {
    if (!(await waitForServer(server))) {
      server.kill();
      stop(`Le serveur de test ne répond pas sur ${BASE} (port déjà utilisé ?).`);
    }
    console.log('\n— Tests de bout en bout —');
    const api = await run('test/api.test.js');
    let unit = 0;
    for (const t of ['video', 'push', 'pdf', 'domain', 'assistant']) {
      console.log(`\n— Tests unitaires : ${t} —`);
      unit += await run(`test/${t}.test.js`);
    }
    code = api || unit ? 1 : 0;
  } finally {
    server.kill();
    fs.rmSync(uploads, { recursive: true, force: true });
  }
  console.log(code ? '\nDes tests ont échoué.' : '\nTous les tests sont passés.');
  process.exit(code);
})();
