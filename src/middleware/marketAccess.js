// Setzt die Markt-Zutrittsregelung (src/domain/marketAccess.js) in den Routen durch.
const settings = require('../domain/settings');
const { evaluate } = require('../domain/marketAccess');

function attachAccess(req, res, next) {
  req.access = evaluate(settings.get('market_access_mode'), req.customer);
  res.locals.access = req.access;
  next();
}

function deny(req, res, message) {
  if (req.customer && req.customer.status === 'pending') {
    return res.status(403).render('gated', { title: 'Freischaltung ausstehend', pending: true });
  }
  if (!req.customer) {
    req.flash('info', message);
    return res.redirect(`/konto/login?next=${encodeURIComponent(req.originalUrl)}`);
  }
  return res.status(403).render('gated', { title: 'Kein Zugang', pending: false });
}

const requireBrowse = (req, res, next) =>
  req.access.canBrowse ? next() : deny(req, res, 'Dieser Marktplatz ist geschlossen. Bitte melden Sie sich mit einem freigeschalteten Konto an.');
const requireBuy = (req, res, next) =>
  req.access.canBuy ? next() : deny(req, res, 'Zum Bestellen ist ein freigeschaltetes Kundenkonto erforderlich.');
const requireNegotiate = (req, res, next) =>
  req.access.canNegotiate ? next() : deny(req, res, 'Zum Verhandeln ist ein freigeschaltetes Kundenkonto erforderlich.');

module.exports = { attachAccess, requireBrowse, requireBuy, requireNegotiate };
