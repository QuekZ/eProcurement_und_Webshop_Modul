// Kleine Hilfsfunktionen für Formatierung und Eingaben.
const crypto = require('node:crypto');

// Geldbeträge werden überall als ganze Cent (Integer) gespeichert,
// damit keine Rundungsfehler durch Gleitkommazahlen entstehen.
function formatMoney(cents, currency = 'EUR') {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency }).format((Number(cents) || 0) / 100);
}

// "12,90" / "12.90" / "1.299,00" -> 1290 / 1290 / 129900
function parseMoney(input) {
  if (input === undefined || input === null || String(input).trim() === '') return null;
  let s = String(input).trim().replace(/[€\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const value = Number(s);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

// Cent -> "12,90" für Formularfelder
function centsToInput(cents) {
  if (cents === null || cents === undefined) return '';
  return (Number(cents) / 100).toFixed(2).replace('.', ',');
}

function formatDate(value, withTime = true) {
  if (!value) return '';
  const date = new Date(String(value).includes('T') ? value : String(value).replace(' ', 'T') + 'Z');
  const opts = withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' };
  return new Intl.DateTimeFormat('de-DE', opts).format(date);
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'eintrag';
}

const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('hex');

function toInt(value, fallback = 0) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

// SQLite-kompatibler Zeitstempel (UTC), z. B. "2026-10-22 14:03:00"
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

module.exports = { formatMoney, parseMoney, centsToInput, formatDate, slugify, randomToken, toInt, nowSql };
