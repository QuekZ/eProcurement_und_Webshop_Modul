// Admin-Panel: Login, Dashboard und Einbindung der Unterbereiche.
const express = require('express');
const users = require('../../domain/users');
const orders = require('../../domain/orders');
const products = require('../../domain/products');
const settings = require('../../domain/settings');
const { MODES } = require('../../domain/marketAccess');
const { requireAdmin, requireRole } = require('../../middleware/auth');

const router = express.Router();

// Admin-Templates nutzen ein eigenes Layout
router.use((req, res, next) => { res.locals.section = req.path.split('/')[1] || 'dashboard'; next(); });

router.get('/login', (req, res) => {
  if (req.admin) return res.redirect('/admin');
  res.render('admin/login', { title: 'Admin-Login', error: null });
});

router.post('/login', (req, res, next) => {
  const user = users.authenticate(req.body.email, req.body.password);
  if (!user) return res.status(401).render('admin/login', { title: 'Admin-Login', error: 'E-Mail oder Passwort ist falsch.' });
  const keep = { cart: req.session.cart, customerId: req.session.customerId };
  req.session.regenerate((err) => {
    if (err) return next(err);
    Object.assign(req.session, keep, { adminId: user.id });
    res.redirect('/admin');
  });
});

router.post('/logout', (req, res) => {
  delete req.session.adminId;
  res.redirect('/admin/login');
});

// Ab hier: nur angemeldete Backoffice-Benutzer
router.use(requireAdmin);

router.get('/', (req, res) => {
  const recent = orders.list().slice(0, 8);
  res.render('admin/dashboard', {
    title: 'Dashboard',
    stats: orders.stats(),
    recent,
    lowStock: products.lowStock(5),
    mode: MODES[settings.get('market_access_mode')],
    ORDER_STATUS: orders.STATUS,
  });
});

// Datenpflege: Admin + Redakteur
router.use('/produkte', require('./products'));
router.use('/', require('./catalog')); // /kategorien, /anbieter, /faq

// Vertrieb & System: nur Admin
router.use('/bestellungen', requireRole('admin'), require('./orders'));
router.use('/verhandlungen', requireRole('admin'), require('./negotiations'));
router.use('/kunden', requireRole('admin'), require('./customers'));
router.use('/tickets', requireRole('admin'), require('./tickets'));
router.use('/', requireRole('admin'), require('./system')); // /einstellungen, /benutzer, /schnittstellen

module.exports = router;
