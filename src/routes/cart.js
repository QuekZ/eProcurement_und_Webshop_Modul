const router = require('express').Router();
const catalog = require('../services/catalog');
const orders = require('../services/orders');
const payment = require('../services/payment');
const { canAccess } = require('../services/access');

// Lädt die Warenkorbpositionen; Produkte ohne Marktzugang werden entfernt.
async function loadCart(req) {
  const cart = req.session.cart || {};
  const items = [];
  for (const [id, quantity] of Object.entries(cart)) {
    const product = await catalog.getProduct(id, req.level);
    if (product) items.push({ product, quantity, unit_price: product.price });
    else delete cart[id];
  }
  return items;
}

function totals(items, discountRow = null) {
  const lines = items.map((i) => ({ ...i.product, quantity: i.quantity, unit_price: i.unit_price }));
  const subtotal = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const shipping = orders.shippingCost(lines);
  const discount = orders.discountAmount(subtotal, discountRow);
  return {
    subtotal, shipping, discount, discountCode: discountRow ? discountRow.code : null, discountPercent: discountRow ? discountRow.percent : 0,
    total: subtotal - discount + shipping, needsAddress: lines.some((l) => orders.needsShipping(l.object_type)),
    // Warenwert der Boxen – Grundlage für „Noch X € bis zum kostenlosen Versand“
    shippableSubtotal: lines.filter((l) => orders.needsShipping(l.object_type)).reduce((s, l) => s + l.unit_price * l.quantity, 0),
  };
}

function paymentMethods(user) {
  return Object.entries(payment.METHODS).filter(([, m]) => canAccess(user, m.minLevel));
}

// Kasse anzeigen; Gäste (ohne Konto) wählen zuerst zwischen Anmelden und Gastbestellung.
async function renderCheckout(req, res, extra = {}) {
  const items = await loadCart(req);
  if (!items.length) return res.redirect('/warenkorb');
  const guest = !req.user;
  if (guest && !('gast' in req.query) && !extra.error) return res.render('checkout-choice', { title: 'Kasse' });
  const discountRow = await orders.findDiscount(req.session.discountCode);
  if (!discountRow) delete req.session.discountCode;
  res.status(extra.error ? 400 : 200).render('checkout', {
    title: 'Kasse', items, totals: totals(items, discountRow), methods: paymentMethods(req.user),
    action: guest ? '/warenkorb/kasse?gast=1' : '/warenkorb/kasse', contract: null, guest, form: req.body || {}, ...extra,
  });
}

router.get('/', async (req, res) => {
  const items = await loadCart(req);
  res.render('cart', { title: 'Warenkorb', items, totals: totals(items), freeFrom: orders.FREE_SHIPPING_FROM });
});

router.post('/add', async (req, res) => {
  const product = await catalog.getProduct(req.body.product_id, req.level);
  if (!product) return res.redirect('/produkte');
  const qty = Math.max(1, parseInt(req.body.quantity, 10) || 1);
  req.session.cart = req.session.cart || {};
  req.session.cart[product.id] = (req.session.cart[product.id] || 0) + qty;
  req.session.flash = { type: 'success', text: `${product.name} wurde in den Warenkorb gelegt.` };
  res.redirect(req.get('Referer') || '/warenkorb');
});

router.post('/update', (req, res) => {
  const cart = req.session.cart || {};
  const qty = parseInt(req.body.quantity, 10);
  if (qty > 0) cart[req.body.product_id] = qty;
  else delete cart[req.body.product_id];
  res.redirect('/warenkorb');
});

// Rabattcode einlösen (leer = entfernen); er wird bis zur Bestellung in der Session gehalten.
router.post('/rabatt', async (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  const back = req.user ? '/warenkorb/kasse' : '/warenkorb/kasse?gast=1';
  if (!code) {
    delete req.session.discountCode;
    return res.redirect(back);
  }
  const row = await orders.findDiscount(code);
  if (row) {
    req.session.discountCode = row.code;
    req.session.flash = { type: 'success', text: `Rabattcode ${row.code} eingelöst: −${row.percent} %.` };
  } else {
    req.session.flash = { type: 'error', text: 'Dieser Rabattcode ist ungültig oder abgelaufen.' };
  }
  res.redirect(back);
});

router.get('/kasse', (req, res) => renderCheckout(req, res));

router.post('/kasse', async (req, res) => {
  const items = await loadCart(req);
  try {
    const order = await orders.createOrder({
      user: req.user,
      guest: req.user ? null : { name: req.body.name, email: req.body.email },
      items,
      paymentMethod: req.body.payment_method,
      paymentData: req.body,
      address: req.body.address,
      billingAddress: req.body.billing_address,
      discountCode: req.session.discountCode,
      digitalConsent: Boolean(req.body.consent_digital),
    });
    req.session.cart = {};
    delete req.session.discountCode;
    req.session.flash = { type: 'success', text: `Bestellung ${order.order_no} wurde aufgegeben.` };
    if (req.user) return res.redirect(`/konto/bestellungen/${order.id}?neu=1`);
    // Gäste haben kein Konto: Die Bestellung bleibt über die Session abrufbar.
    req.session.guestOrders = [...(req.session.guestOrders || []), order.id];
    res.redirect(`/warenkorb/bestellung/${order.id}?neu=1`);
  } catch (err) {
    await renderCheckout(req, res, { error: err.message });
  }
});

// Bestellbestätigung für Gäste (nur in derselben Browser-Sitzung).
router.get('/bestellung/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!(req.session.guestOrders || []).includes(id)) return next();
  const order = await orders.getOrder(id);
  if (!order) return next();
  res.render('account/order', { title: `Bestellung ${order.order_no}`, order, contract: null, justOrdered: 'neu' in req.query, canRefund: false, guest: true });
});

module.exports = router;
module.exports.totals = totals;
module.exports.paymentMethods = paymentMethods;
