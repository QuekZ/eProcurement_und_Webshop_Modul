// Electronic Customer Care: FAQ, Support-Tickets.
const express = require('express');
const support = require('../domain/support');
const { toInt } = require('../utils/format');

const router = express.Router();

// Zugriff auf ein Ticket: als Eigentümer (Kundenkonto) oder über das geheime Token (Gäste)
function canAccess(req, ticket) {
  if (!ticket) return false;
  if (req.customer && ticket.customer_id === req.customer.id) return true;
  return req.query.token === ticket.access_token || req.body?.token === ticket.access_token;
}

router.get('/', (req, res) => {
  const c = req.customer || {};
  res.render('support/index', {
    title: 'Hilfe & Kontakt',
    faqs: support.listFaqs(),
    error: null,
    values: { name: c.first_name ? `${c.first_name} ${c.last_name}` : '', email: c.email || '', order_number: req.query.order || '' },
  });
});

router.post('/', (req, res) => {
  try {
    const ticket = support.createTicket({ customer: req.customer, ...req.body });
    req.flash('success', `Ihre Anfrage #${ticket.id} wurde erstellt. Wir melden uns schnellstmöglich.`);
    res.redirect(`/support/ticket/${ticket.id}?token=${ticket.access_token}`);
  } catch (err) {
    res.render('support/index', { title: 'Hilfe & Kontakt', faqs: support.listFaqs(), error: err.message, values: req.body });
  }
});

router.get('/ticket/:id', (req, res) => {
  const ticket = support.getTicket(toInt(req.params.id));
  if (!canAccess(req, ticket)) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Ticket nicht gefunden.' });
  res.render('support/ticket', { title: `Anfrage #${ticket.id}`, ticket, STATUS: support.STATUS, token: req.query.token || '' });
});

router.post('/ticket/:id', (req, res) => {
  const ticket = support.getTicket(toInt(req.params.id));
  if (!canAccess(req, ticket)) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Ticket nicht gefunden.' });
  try {
    support.addMessage(ticket.id, 'customer', ticket.name, req.body.body);
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect(`/support/ticket/${ticket.id}${req.body.token ? `?token=${encodeURIComponent(req.body.token)}` : ''}`);
});

module.exports = router;
