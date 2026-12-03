// Datenbankzugriff über das in Node.js eingebaute SQLite-Modul (node:sqlite).
// Keine externe Datenbank nötig – die Daten liegen in data/shop.db.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');

const db = new DatabaseSync(config.DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// Spalten, die nach der ersten Version hinzugekommen sind. schema.sql legt nur fehlende
// Tabellen an – bestehende Datenbanken werden hier automatisch nachgerüstet.
const ADDED_COLUMNS = [
  ['order_items', 'cancelled_qty', 'INTEGER NOT NULL DEFAULT 0'],
  ['orders', 'refunded_cents', 'INTEGER NOT NULL DEFAULT 0'],
];
for (const [table, column, definition] of ADDED_COLUMNS) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// node:sqlite kann weder `undefined` noch Booleans binden -> vorher umwandeln.
function normalize(value) {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}
const bind = (params) => params.map(normalize);

const one = (sql, ...params) => db.prepare(sql).get(...bind(params));
const all = (sql, ...params) => db.prepare(sql).all(...bind(params));
const run = (sql, ...params) => db.prepare(sql).run(...bind(params));

// Hilfsfunktionen für INSERT/UPDATE aus einem Objekt.
// Achtung: Tabellen- und Spaltennamen kommen nur aus dem Code, nie aus Benutzereingaben.
function insert(table, data) {
  const keys = Object.keys(data);
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
  return Number(run(sql, ...keys.map((k) => data[k])).lastInsertRowid);
}

function update(table, id, data) {
  const keys = Object.keys(data);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => data[k]), id);
}

// Führt fn() in einer Transaktion aus (alles oder nichts).
// Verschachtelte Aufrufe laufen einfach in der äußeren Transaktion mit.
let depth = 0;
function transaction(fn) {
  if (depth > 0) return fn();
  depth++;
  try { return outerTransaction(fn); } finally { depth--; }
}

function outerTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { db, one, all, run, insert, update, transaction };
