// Admin: Bestellungen – Status, Zahlung, Sendungsverfolgung, EDI/XML-Export, Übergabe an Logistik.
const express = require('express');
const orders = require('../../domain/orders');
const edi = require('../../domain/edi');
const settings = require('../../domain/settings');
const { PAYMENT_STATUS, PROVIDERS } = require('../../domain/payments');
const { toInt } = require('../../utils/format');

const router = express.Router();

router.get('/', (req, res) => {
  const filters = { status: orders.STATUS[req.query.status] ? req.query.status : '', q: req.query.q || '' };
  res.render('admin/orders/list', { title: 'Bestellungen', items: orders.list(filters), filters, ORDER_STATUS: orders.STATUS, PAYMENT_STATUS, PROVIDERS });
});

router.get('/:id', (req, res) => {
  const order = orders.getById(toInt(req.params.id));
  if (!order) return res.redirect('/admin/bestellungen');
  res.render('admin/orders/detail', {
    title: `Bestellung ${order.order_number}`, order, ORDER_STATUS: orders.STATUS, PAYMENT_STATUS, PROVIDERS,
    cancellableQty: (item) => orders.cancellableQty(order, item, 'admin'),
  });
});

// Einzelne Position stornieren (nur physische Produkte)
router.post('/:id/positionen/:itemId/stornieren', (req, res) => {
  try {
    orders.cancelItem(toInt(req.params.id), toInt(req.params.itemId), toInt(req.body.quantity, 0), {
      by: 'admin', actor: req.admin.name, reason: String(req.body.reason || '').trim().slice(0, 200),
    });
    req.flash('success', 'Position storniert.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect(`/admin/bestellungen/${req.params.id}`);
});

router.post('/:id', (req, res) => {
  try {
    orders.updateStatus(toInt(req.params.id), req.body, req.admin.name);
    req.flash('success', 'Bestellung aktualisiert.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect(`/admin/bestellungen/${req.params.id}`);
});

// EDIFACT ORDERS an den Logistikpartner übergeben (Datei im Postausgang)
router.post('/:id/logistik', (req, res) => {
  const order = orders.getById(toInt(req.params.id));
  try {
    const file = edi.sendToLogistics(order);
    orders.logEvent(order.id, 'edi', `EDIFACT-Nachricht ${file} an Logistikpartner (${settings.get('edi_receiver_id')}) übergeben.`, req.admin.name);
    if (['received', 'confirmed'].includes(order.status)) orders.updateStatus(order.id, { status: 'processing' }, req.admin.name);
    req.flash('success', `EDIFACT-Datei ${file} erzeugt.`);
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect(`/admin/bestellungen/${req.params.id}`);
});

router.get('/:id/export.:format', (req, res) => {
  const order = orders.getById(toInt(req.params.id));
  if (!order) return res.redirect('/admin/bestellungen');
  if (req.params.format === 'xml') {
    return res.type('application/xml').attachment(`${order.order_number}.xml`).send(edi.orderToXml(order));
  }
  res.type('text/plain').attachment(`ORDERS_${order.order_number}.edi`).send(edi.orderToEdifact(order));
});

module.exports = router;
