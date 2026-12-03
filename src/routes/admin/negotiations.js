// Admin: Preisverhandlungen beantworten (annehmen, Gegenangebot, ablehnen).
const express = require('express');
const negotiations = require('../../domain/negotiations');
const { parseMoney, toInt } = require('../../utils/format');

const router = express.Router();

router.get('/', (req, res) => {
  const status = negotiations.STATUS[req.query.status] ? req.query.status : '';
  res.render('admin/negotiations', { title: 'Preisverhandlungen', items: negotiations.listAll(status), status, STATUS: negotiations.STATUS });
});

router.post('/:id', (req, res) => {
  const id = toInt(req.params.id);
  const { action, message } = req.body;
  try {
    if (action === 'accept') negotiations.adminAccept(id, message);
    else if (action === 'counter') negotiations.adminCounter(id, parseMoney(req.body.counter_price), message);
    else if (action === 'reject') negotiations.adminReject(id, message);
    else throw new Error('Unbekannte Aktion.');
    req.flash('success', 'Verhandlung aktualisiert.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect('/admin/verhandlungen');
});

module.exports = router;
