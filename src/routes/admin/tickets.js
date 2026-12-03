// Admin: Support-Tickets beantworten (Electronic Customer Care).
const express = require('express');
const support = require('../../domain/support');
const { toInt } = require('../../utils/format');

const router = express.Router();

router.get('/', (req, res) => {
  const status = support.STATUS[req.query.status] ? req.query.status : '';
  res.render('admin/tickets/list', { title: 'Support-Tickets', items: support.listTickets(status), status, STATUS: support.STATUS });
});

router.get('/:id', (req, res) => {
  const ticket = support.getTicket(toInt(req.params.id));
  if (!ticket) return res.redirect('/admin/tickets');
  res.render('admin/tickets/detail', { title: `Ticket #${ticket.id}`, ticket, STATUS: support.STATUS });
});

router.post('/:id', (req, res) => {
  const id = toInt(req.params.id);
  try {
    if (req.body.body) support.addMessage(id, 'staff', req.admin.name, req.body.body);
    if (req.body.status) support.setStatus(id, req.body.status);
    req.flash('success', 'Ticket aktualisiert.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect(`/admin/tickets/${id}`);
});

module.exports = router;
