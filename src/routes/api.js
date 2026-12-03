// Partner-Schnittstellen (maschinenlesbar).
// ANFORDERUNG: Technische & organisatorische Kapazität -> Schnittstellen-Standards (JSON, XML, EDIFACT)
// ANFORDERUNG: Digitale Logistik-Anbindung (EDI) -> Rückmeldung des Lieferstatus durch den Logistikpartner
//
// Öffentlich (abhängig vom Marktzugang):  GET /api/products, /api/products.xml, /api/suppliers
// Mit API-Key (Header X-API-Key):         GET /api/orders/:number(.xml|.edi), POST /api/logistics/status
const crypto = require('node:crypto');
const express = require('express');
const settings = require('../domain/settings');
const products = require('../domain/products');
const catalog = require('../domain/catalog');
const orders = require('../domain/orders');
const edi = require('../domain/edi');

const router = express.Router();

function requireApiKey(req, res, next) {
  const sent = Buffer.from(String(req.get('x-api-key') || ''));
  const expected = Buffer.from(String(settings.get('api_key')));
  if (sent.length === expected.length && crypto.timingSafeEqual(sent, expected)) return next();
  res.status(401).json({ error: 'Ungültiger oder fehlender API-Schlüssel (Header X-API-Key).' });
}

// Katalogdaten sind nur im offenen/beschränkten Markt öffentlich, im geschlossenen nur mit API-Key.
function catalogAccess(req, res, next) {
  if (settings.get('market_access_mode') !== 'closed') return next();
  return requireApiKey(req, res, next);
}

const publicProduct = (p, withPrice) => ({
  sku: p.sku, name: p.name, slug: p.slug, object_type: p.object_type,
  category: p.category_name, supplier: p.supplier_name,
  short_description: p.short_description, intended_use: p.intended_use, quality: p.quality,
  specifications: products.parseSpecs(p.specifications),
  price: withPrice ? p.price_cents / 100 : null,
  currency: settings.get('currency'),
  in_stock: p.object_type === 'digital' || p.stock > 0,
  delivery_days: p.delivery_days,
});

router.get('/products', catalogAccess, (req, res) => {
  const withPrice = settings.get('market_access_mode') === 'open';
  res.json(products.search({ q: req.query.q, category: req.query.category, type: req.query.type }).map((p) => publicProduct(p, withPrice)));
});

router.get('/products.xml', catalogAccess, (req, res) => {
  res.type('application/xml').send(edi.productsToXml(products.search({})));
});

router.get('/suppliers', catalogAccess, (req, res) => {
  res.json(catalog.searchSuppliers({ q: req.query.q, country: req.query.country }).map(({ id, created_at, ...s }) => s));
});

// Bestellungen für Partner (ERP, Logistik)
router.get('/orders/:number', requireApiKey, (req, res) => {
  const match = /^(.+?)(\.xml|\.edi)?$/.exec(req.params.number);
  const order = orders.getByNumber(match[1]);
  if (!order) return res.status(404).json({ error: 'Bestellung nicht gefunden.' });
  if (match[2] === '.xml') return res.type('application/xml').send(edi.orderToXml(order));
  if (match[2] === '.edi') return res.type('application/edifact').send(edi.orderToEdifact(order));
  const { contract_snapshot, ...rest } = order;
  res.json(rest);
});

// Statusmeldung des Logistikpartners, z. B.:
// POST /api/logistics/status  { "order_number": "ES-2026-00001", "status": "shipped", "carrier": "DHL", "tracking_number": "00340..." }
router.post('/logistics/status', requireApiKey, (req, res) => {
  const { order_number, status, carrier, tracking_number } = req.body || {};
  const order = orders.getByNumber(String(order_number || ''));
  if (!order) return res.status(404).json({ error: 'Bestellung nicht gefunden.' });
  if (!['processing', 'shipped', 'delivered'].includes(status)) {
    return res.status(400).json({ error: 'status muss processing, shipped oder delivered sein.' });
  }
  const updated = orders.updateStatus(order.id, { status, carrier, tracking_number }, `Logistikpartner (${carrier || 'API'})`);
  res.json({ ok: true, order_number: updated.order_number, status: updated.status, tracking_number: updated.tracking_number });
});

module.exports = router;
