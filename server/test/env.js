'use strict';
// Lecture de server/.env pour les tests, SANS modifier process.env
// (contrairement à src/lib/core.js) : un test ne doit jamais se connecter par mégarde
// à la base de travail indiquée dans DATABASE_URL.
const fs = require('fs');
const path = require('path');

const ENV_FILE = path.join(__dirname, '..', '.env');

function readEnvFile(file = ENV_FILE) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

module.exports = { readEnvFile, ENV_FILE };
