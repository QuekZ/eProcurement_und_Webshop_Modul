// Backoffice-Benutzer.
// ANFORDERUNG: Technische & organisatorische Kapazität -> "qualifiziertes Datenpflege-Personal"
// Rollen:
//   admin  – darf alles (inkl. Einstellungen, Benutzer, Bestellungen, Kunden)
//   editor – Datenpflege: Produkte, Kategorien, Anbieter, FAQ
const bcrypt = require('bcryptjs');
const { one, all, insert, run } = require('../db/database');

const ROLES = { admin: 'Administrator', editor: 'Datenpflege (Redakteur)' };

function create({ email, name, password, role }) {
  email = String(email || '').trim().toLowerCase();
  if (!email.includes('@') || !name) throw new Error('Bitte Name und gültige E-Mail angeben.');
  if (String(password || '').length < 8) throw new Error('Das Passwort muss mindestens 8 Zeichen lang sein.');
  if (!ROLES[role]) throw new Error('Unbekannte Rolle.');
  if (one('SELECT id FROM users WHERE email = ?', email)) throw new Error('E-Mail bereits vergeben.');
  return insert('users', { email, name, role, password_hash: bcrypt.hashSync(password, 10) });
}

function authenticate(email, password) {
  const user = one('SELECT * FROM users WHERE email = ?', String(email || '').trim().toLowerCase());
  return user && bcrypt.compareSync(String(password || ''), user.password_hash) ? user : null;
}

const getById = (id) => one('SELECT id, email, name, role, created_at FROM users WHERE id = ?', id);
const list = () => all('SELECT id, email, name, role, created_at FROM users ORDER BY name');
const changePassword = (id, password) => {
  if (String(password || '').length < 8) throw new Error('Das Passwort muss mindestens 8 Zeichen lang sein.');
  run('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(password, 10), id);
};
function remove(id) {
  const admins = one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").n;
  const user = getById(id);
  if (user?.role === 'admin' && admins <= 1) throw new Error('Der letzte Administrator kann nicht gelöscht werden.');
  run('DELETE FROM users WHERE id = ?', id);
}

module.exports = { ROLES, create, authenticate, getById, list, changePassword, remove };
