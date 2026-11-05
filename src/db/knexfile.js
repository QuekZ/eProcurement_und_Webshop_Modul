const fs = require('fs');
const path = require('path');

const dbFile = process.env.DB_FILE || path.join(__dirname, '..', '..', 'data', 'shop.sqlite');

// SQLite legt die Datei selbst an, aber nicht den Ordner – daher hier sicherstellen.
if (!process.env.DATABASE_URL && dbFile !== ':memory:') {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
}

// SQLite für die lokale Entwicklung. Für den Produktivbetrieb genügt z. B.
// DB_CLIENT=pg DATABASE_URL=postgres://... (zusätzlich `npm i pg`).
module.exports = {
  client: process.env.DB_CLIENT || 'better-sqlite3',
  connection: process.env.DATABASE_URL || {
    filename: dbFile,
  },
  useNullAsDefault: true,
  migrations: { directory: path.join(__dirname, 'migrations') },
  seeds: { directory: path.join(__dirname, 'seeds') },
};
