// Admin: Einstellungen, Backoffice-Benutzer, Schnittstellen-Übersicht.
const path = require('node:path');
const express = require('express');
const config = require('../../config');
const settings = require('../../domain/settings');
const users = require('../../domain/users');
const edi = require('../../domain/edi');
const { parseMoney, centsToInput, toInt } = require('../../utils/format');

const router = express.Router();

// ---------- Einstellungen (Formular wird aus settings.SCHEMA generiert) ----------
router.get('/einstellungen', (req, res) => {
  const values = settings.getAll();
  const groups = {};
  for (const field of settings.SCHEMA) {
    let value = values[field.key];
    if (field.type === 'money') value = centsToInput(value);
    if (field.type === 'multiselect') value = String(value).split(',');
    (groups[field.group] ||= []).push({ ...field, value });
  }
  res.render('admin/settings', { title: 'Einstellungen', groups });
});

router.post('/einstellungen', (req, res) => {
  const values = {};
  for (const field of settings.SCHEMA) {
    let v = req.body[field.key];
    if (field.type === 'multiselect') v = [].concat(v || []).filter((x) => field.options.some((o) => o.value === x)).join(',');
    else if (field.type === 'money') v = parseMoney(v) ?? 0;
    else if (field.type === 'select') { if (!field.options.some((o) => o.value === v)) continue; }
    else if (v === undefined) continue;
    values[field.key] = v;
  }
  settings.save(values);
  req.flash('success', 'Einstellungen gespeichert.');
  res.redirect('/admin/einstellungen');
});

// ---------- Backoffice-Benutzer (Datenpflege-Personal) ----------
router.get('/benutzer', (req, res) => res.render('admin/users', { title: 'Benutzer', items: users.list(), ROLES: users.ROLES }));

router.post('/benutzer', (req, res) => {
  try {
    users.create(req.body);
    req.flash('success', 'Benutzer angelegt.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect('/admin/benutzer');
});

router.post('/benutzer/:id/passwort', (req, res) => {
  try {
    users.changePassword(toInt(req.params.id), req.body.password);
    req.flash('success', 'Passwort geändert.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect('/admin/benutzer');
});

router.post('/benutzer/:id/loeschen', (req, res) => {
  try {
    if (toInt(req.params.id) === req.admin.id) throw new Error('Sie können sich nicht selbst löschen.');
    users.remove(toInt(req.params.id));
    req.flash('success', 'Benutzer gelöscht.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect('/admin/benutzer');
});

// ---------- Schnittstellen ----------
router.get('/schnittstellen', (req, res) => {
  res.render('admin/interfaces', { title: 'Schnittstellen', outbox: edi.listOutbox(), baseUrl: `${req.protocol}://${req.get('host')}` });
});

router.get('/schnittstellen/outbox/:file', (req, res) => {
  res.type('text/plain').sendFile(path.join(config.EDI_OUTBOX_DIR, path.basename(req.params.file)));
});

module.exports = router;
