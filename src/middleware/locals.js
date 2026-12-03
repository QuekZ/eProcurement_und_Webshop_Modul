// Stellt Daten und Hilfsfunktionen bereit, die in allen Templates verfügbar sind.
const settings = require('../domain/settings');
const cart = require('../domain/cart');
const fmt = require('../utils/format');
const { OBJECT_TYPES, getType } = require('../domain/objectTypes');
const { MODES } = require('../domain/marketAccess');

module.exports = function locals(req, res, next) {
  const s = settings.getAll();
  res.locals.settings = s;
  res.locals.path = req.path;
  res.locals.cartCount = cart.count(req.session);
  res.locals.OBJECT_TYPES = OBJECT_TYPES;
  res.locals.getType = getType;
  res.locals.MARKET_MODES = MODES;
  res.locals.money = (cents) => fmt.formatMoney(cents, s.currency);
  res.locals.date = fmt.formatDate;
  res.locals.centsToInput = fmt.centsToInput;
  res.locals.title = s.shop_name;
  next();
};
