// Zentrale Konfiguration. Alles, was sich zwischen Umgebungen unterscheidet,
// kann über Umgebungsvariablen überschrieben werden (siehe docs/ANPASSEN.md).
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');

const dirs = {
  UPLOAD_DIR: path.join(ROOT, 'public', 'uploads'), // öffentliche Produktbilder
  DOWNLOAD_DIR: path.join(DATA_DIR, 'downloads'), // geschützte Dateien digitaler Güter
  EDI_OUTBOX_DIR: path.join(DATA_DIR, 'edi-outbox'), // erzeugte EDIFACT-Nachrichten an den Logistikpartner
};
for (const dir of [DATA_DIR, ...Object.values(dirs)]) fs.mkdirSync(dir, { recursive: true });

// Session-Secret: aus der Umgebung oder einmalig zufällig erzeugt und gespeichert.
function loadSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(DATA_DIR, '.session-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

module.exports = {
  ROOT,
  DATA_DIR,
  ...dirs,
  PORT: Number(process.env.PORT) || 3000,
  DB_PATH: process.env.DB_PATH || path.join(DATA_DIR, 'shop.db'),
  SESSION_SECRET: loadSessionSecret(),
  IS_PROD: process.env.NODE_ENV === 'production',
};
