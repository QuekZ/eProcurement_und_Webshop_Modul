// Admin: Kunden (Marktteilnehmer) – Freischaltung, Bonität, Referenzen.
const express = require('express');
const customers = require('../../domain/customers');
const orders = require('../../domain/orders');
const { toInt } = require('../../utils/format');

const router = express.Router();

router.get('/', (req, res) => {
  const filters = { status: customers.STATUS[req.query.status] ? req.query.status : '', q: req.query.q || '' };
  res.render('admin/customers/list', { title: 'Kunden', items: customers.list(filters), filters, STATUS: customers.STATUS, CREDIT_RATINGS: customers.CREDIT_RATINGS });
});

router.get('/:id', (req, res) => {
  const item = customers.getById(toInt(req.params.id));
  if (!item) return res.redirect('/admin/kunden');
  res.render('admin/customers/form', {
    title: `Kunde: ${item.first_name} ${item.last_name}`, item,
    orders: orders.listForCustomer(item.id), ORDER_STATUS: orders.STATUS,
    STATUS: customers.STATUS, CREDIT_RATINGS: customers.CREDIT_RATINGS,
  });
});

router.post('/:id', (req, res) => {
  customers.adminUpdate(toInt(req.params.id), req.body);
  req.flash('success', 'Kunde gespeichert.');
  res.redirect(`/admin/kunden/${req.params.id}`);
});

module.exports = router;
