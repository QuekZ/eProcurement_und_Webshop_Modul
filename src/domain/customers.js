// Kunden = Marktteilnehmer.
// ANFORDERUNG: Informationsklasse "Marktteilnehmer" -> Adressdaten, Bonitätsauskunft, Referenzen
// ANFORDERUNG: Markt-Zutrittsregelung -> Freischaltung (status) durch das Backoffice
const bcrypt = require('bcryptjs');
const { one, all, insert, update } = require('../db/database');

const STATUS = { pending: 'Wartet auf Freischaltung', approved: 'Freigeschaltet', blocked: 'Gesperrt' };
const CREDIT_RATINGS = { unchecked: 'Nicht geprüft', good: 'Gut', medium: 'Mittel', poor: 'Schlecht' };
const ADDRESS_FIELDS = ['company', 'first_name', 'last_name', 'street', 'zip', 'city', 'country', 'phone'];

const pick = (data, fields) => Object.fromEntries(fields.map((f) => [f, (data[f] ?? '').toString().trim() || null]));

function register(data, status) {
  const email = String(data.email || '').trim().toLowerCase();
  if (!email.includes('@')) throw new Error('Bitte eine gültige E-Mail-Adresse angeben.');
  if (String(data.password || '').length < 8) throw new Error('Das Passwort muss mindestens 8 Zeichen lang sein.');
  if (!data.first_name || !data.last_name) throw new Error('Bitte Vor- und Nachname angeben.');
  if (one('SELECT id FROM customers WHERE email = ?', email)) throw new Error('Für diese E-Mail-Adresse existiert bereits ein Konto.');
  return insert('customers', {
    ...pick(data, ADDRESS_FIELDS),
    email,
    password_hash: bcrypt.hashSync(data.password, 10),
    reference_info: data.reference_info || null,
    status,
  });
}

function authenticate(email, password) {
  const customer = one('SELECT * FROM customers WHERE email = ?', String(email || '').trim().toLowerCase());
  if (!customer || !bcrypt.compareSync(String(password || ''), customer.password_hash)) return null;
  return customer;
}

const getById = (id) => one('SELECT * FROM customers WHERE id = ?', id);

function list({ status, q } = {}) {
  const where = [];
  const params = [];
  if (status) { where.push('status = ?'); params.push(status); }
  if (q) { where.push('(email LIKE ? OR last_name LIKE ? OR company LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  return all(`SELECT * FROM customers ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC`, ...params);
}

// Kunde ändert eigene Adressdaten
const updateProfile = (id, data) => update('customers', id, pick(data, ADDRESS_FIELDS));

// Backoffice: Adressdaten + Freischaltung + Bonität + Referenzen
function adminUpdate(id, data) {
  const row = pick(data, ADDRESS_FIELDS);
  if (STATUS[data.status]) row.status = data.status;
  if (CREDIT_RATINGS[data.credit_rating]) row.credit_rating = data.credit_rating;
  row.reference_info = data.reference_info || null;
  update('customers', id, row);
}

module.exports = { STATUS, CREDIT_RATINGS, register, authenticate, getById, list, updateProfile, adminUpdate };
