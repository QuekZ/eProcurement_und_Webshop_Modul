// Kundenkonto: Registrierung, Login, Profil, Bestellungen, Verhandlungen, Tickets.
const express = require('express');
const customers = require('../domain/customers');
const orders = require('../domain/orders');
const negotiations = require('../domain/negotiations');
const products = require('../domain/products');
const support = require('../domain/support');
const settings = require('../domain/settings');
const { initialCustomerStatus } = require('../domain/marketAccess');
const { requireCustomer } = require('../middleware/auth');
const { requireNegotiate } = require('../middleware/marketAccess');
const { parseMoney, toInt } = require('../utils/format');

const router = express.Router();

// Nur relative Weiterleitungen erlauben (Schutz vor Open Redirect)
const safeNext = (value) => (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/konto');

router.get('/login', (req, res) => {
  if (req.customer) return res.redirect('/konto');
  res.render('account/login', { title: 'Anmelden', next: safeNext(req.query.next), error: null, email: '' });
});

router.post('/login', (req, res, nextMiddleware) => {
  const customer = customers.authenticate(req.body.email, req.body.password);
  const next = safeNext(req.body.next);
  if (!customer || customer.status === 'blocked') {
    return res.status(401).render('account/login', { title: 'Anmelden', next, error: customer ? 'Dieses Konto ist gesperrt.' : 'E-Mail oder Passwort ist falsch.', email: req.body.email });
  }
  // Neue Session-ID nach Login (Schutz vor Session Fixation), Warenkorb bleibt erhalten
  const savedCart = req.session.cart;
  req.session.regenerate((err) => {
    if (err) return nextMiddleware(err);
    req.session.customerId = customer.id;
    req.session.cart = savedCart || [];
    req.flash('success', `Willkommen zurück, ${customer.first_name}!`);
    res.redirect(next);
  });
});

router.get('/registrieren', (req, res) => res.render('account/register', { title: 'Registrieren', error: null, values: {} }));

router.post('/registrieren', (req, res) => {
  try {
    const status = initialCustomerStatus(settings.get('market_access_mode'));
    const id = customers.register(req.body, status);
    req.session.customerId = id;
    req.flash('success', status === 'approved'
      ? 'Ihr Konto wurde angelegt.'
      : 'Ihr Konto wurde angelegt und wird nun geprüft. Sie werden nach der Freischaltung vollen Zugriff erhalten.');
    res.redirect('/konto');
  } catch (err) {
    res.render('account/register', { title: 'Registrieren', error: err.message, values: req.body });
  }
});

router.post('/logout', (req, res) => {
  delete req.session.customerId;
  req.session.cart = [];
  res.redirect('/');
});

router.get('/', requireCustomer, (req, res) => {
  res.render('account/overview', {
    title: 'Mein Konto',
    orders: orders.listForCustomer(req.customer.id),
    tickets: support.listForCustomer(req.customer.id),
    ORDER_STATUS: orders.STATUS,
    STATUS: customers.STATUS,
    CREDIT_RATINGS: customers.CREDIT_RATINGS,
    TICKET_STATUS: support.STATUS,
  });
});

router.post('/profil', requireCustomer, (req, res) => {
  customers.updateProfile(req.customer.id, req.body);
  req.flash('success', 'Ihre Daten wurden gespeichert.');
  res.redirect('/konto');
});

router.get('/bestellungen/:number', requireCustomer, (req, res) => res.redirect(`/bestellung/${encodeURIComponent(req.params.number)}`));

// ---------- Preisverhandlungen ----------
router.get('/verhandlungen', requireCustomer, (req, res) => {
  res.render('account/negotiations', { title: 'Meine Preisverhandlungen', negotiations: negotiations.listForCustomer(req.customer.id), STATUS: negotiations.STATUS });
});

router.post('/verhandlungen', requireCustomer, requireNegotiate, (req, res) => {
  const product = products.getById(toInt(req.body.product_id));
  try {
    if (!product || !product.active) throw new Error('Produkt nicht gefunden.');
    negotiations.create({
      customerId: req.customer.id, product,
      quantity: toInt(req.body.quantity, 0),
      proposedCents: parseMoney(req.body.proposed_price),
      message: req.body.message,
    });
    req.flash('success', 'Ihr Preisvorschlag wurde an den Anbieter gesendet.');
    res.redirect('/konto/verhandlungen');
  } catch (err) {
    req.flash('error', err.message);
    res.redirect(product ? `/produkt/${product.slug}` : '/produkte');
  }
});

router.post('/verhandlungen/:id/:action', requireCustomer, (req, res) => {
  try {
    const id = toInt(req.params.id);
    if (req.params.action === 'annehmen') negotiations.customerAccept(id, req.customer.id);
    else if (req.params.action === 'ablehnen') negotiations.customerReject(id, req.customer.id);
    else throw new Error('Unbekannte Aktion.');
    req.flash('success', 'Die Verhandlung wurde aktualisiert.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect('/konto/verhandlungen');
});

module.exports = router;
