// Warenkorb und Kasse (Checkout).
// ANFORDERUNG: Verhandlungs- & Abschlusslogik -> rechtssicherer Vertragsabschluss
// ANFORDERUNG: Abwicklungs- & Supportsysteme -> Zahlungsabwicklung
const express = require('express');
const cart = require('../domain/cart');
const products = require('../domain/products');
const negotiations = require('../domain/negotiations');
const orders = require('../domain/orders');
const payments = require('../domain/payments');
const { requireBuy, requireBrowse } = require('../middleware/marketAccess');
const { toInt } = require('../utils/format');

const router = express.Router();
const back = (req, fallback = '/warenkorb') => req.get('Referer') || fallback;

router.get('/warenkorb', requireBrowse, (req, res) => {
  res.render('cart', { title: 'Warenkorb', cart: cart.build(req.session, req.customer) });
});

router.post('/warenkorb/add', requireBuy, (req, res) => {
  const product = products.getById(toInt(req.body.product_id));
  if (!product || !product.active) {
    req.flash('error', 'Produkt nicht gefunden.');
    return res.redirect(back(req));
  }
  const qty = Math.max(toInt(req.body.qty, 1), product.min_order_qty);
  cart.add(req.session, product.id, qty);
  req.flash('success', `„${product.name}“ wurde in den Warenkorb gelegt.`);
  res.redirect(back(req));
});

// Angenommene Verhandlung in den Warenkorb (Menge + Preis sind fix)
router.post('/warenkorb/add-negotiation', requireBuy, (req, res) => {
  const n = negotiations.get(toInt(req.body.negotiation_id));
  if (!n || !req.customer || n.customer_id !== req.customer.id || n.status !== 'accepted') {
    req.flash('error', 'Dieses Angebot ist nicht (mehr) gültig.');
    return res.redirect('/konto/verhandlungen');
  }
  cart.add(req.session, n.product_id, n.quantity, n.id);
  req.flash('success', 'Das verhandelte Angebot wurde in den Warenkorb gelegt.');
  res.redirect('/warenkorb');
});

router.post('/warenkorb/update', (req, res) => {
  cart.setQty(req.session, toInt(req.body.index, -1), toInt(req.body.qty, 0));
  res.redirect('/warenkorb');
});

router.post('/warenkorb/remove', (req, res) => {
  cart.remove(req.session, toInt(req.body.index, -1));
  res.redirect('/warenkorb');
});

// ---------- Kasse ----------
function renderCheckout(req, res, error = null, values = null) {
  const built = cart.build(req.session, req.customer);
  if (built.isEmpty) return res.redirect('/warenkorb');
  const c = req.customer || {};
  res.render('checkout', {
    title: 'Kasse',
    cart: built,
    methods: payments.methodsFor(req.customer),
    error,
    values: values || {
      email: c.email, company: c.company, first_name: c.first_name, last_name: c.last_name,
      street: c.street, zip: c.zip, city: c.city, country: c.country || 'DE',
    },
  });
}

router.get('/kasse', requireBuy, (req, res) => {
  if (!req.customer && !req.access.guestCheckout) return res.redirect('/konto/login?next=/kasse');
  renderCheckout(req, res);
});

router.post('/kasse', requireBuy, (req, res) => {
  const built = cart.build(req.session, req.customer);
  try {
    const form = { ...req.body, email: req.customer ? req.customer.email : req.body.email };
    const { order } = orders.place({ cart: built, customer: req.customer, form, access: req.access });
    cart.clear(req.session);
    (req.session.viewableOrders ||= []).push(order.order_number);
    res.redirect(`/bestellung/${order.order_number}?neu=1`);
  } catch (err) {
    const { card_number, ...values } = req.body; // Kartennummer nie zurück ins Formular schreiben
    renderCheckout(req, res, err.message, values);
  }
});

module.exports = router;
