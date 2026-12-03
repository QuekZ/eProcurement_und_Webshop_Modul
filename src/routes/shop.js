// Öffentliche Shop-Seiten.
// ANFORDERUNG: Informations- & Suchfunktionen (Katalog, Suche, Filter, Anbieterverzeichnis)
// ANFORDERUNG: Verhandlungs- & Abschlusslogik (Produktberater = Präferenz-Matching)
// ANFORDERUNG: Electronic Customer Care (Bestellstatus, Rechtstexte)
const path = require('node:path');
const express = require('express');
const config = require('../config');
const products = require('../domain/products');
const catalog = require('../domain/catalog');
const matching = require('../domain/matching');
const orders = require('../domain/orders');
const { STATUS: ORDER_STATUS } = orders;
const { PAYMENT_STATUS } = require('../domain/payments');
const { TYPE_KEYS } = require('../domain/objectTypes');
const { requireBrowse } = require('../middleware/marketAccess');
const { parseMoney, toInt } = require('../utils/format');

const router = express.Router();

// Startseite (bei geschlossenem Markt: Hinweis + Login)
router.get('/', (req, res) => {
  if (!req.access.canBrowse) return res.render('gated', { title: 'Geschlossener Marktplatz', pending: req.customer?.status === 'pending' });
  res.render('home', { products: products.latest(8), categories: catalog.listCategories() });
});

// Katalog mit Suche, Filtern und Sortierung
router.get('/produkte', requireBrowse, (req, res) => {
  const q = req.query;
  const filters = {
    q: q.q || '',
    category: q.category || '',
    supplier: q.supplier || '',
    type: TYPE_KEYS.includes(q.type) ? q.type : '',
    minPrice: parseMoney(q.min),
    maxPrice: parseMoney(q.max),
    inStock: q.inStock === '1',
    negotiable: q.negotiable === '1',
    sort: q.sort || 'relevance',
  };
  res.render('products', {
    title: 'Produkte',
    results: products.search(filters),
    filters,
    query: q,
    categories: catalog.listCategories(),
    suppliers: catalog.searchSuppliers(),
  });
});

router.get('/produkt/:slug', requireBrowse, (req, res) => {
  const product = products.getBySlug(req.params.slug);
  if (!product) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Dieses Produkt existiert nicht.' });
  res.render('product', {
    title: product.name,
    product,
    specs: products.parseSpecs(product.specifications),
    tiers: products.getTiers(product.id),
    related: products.search({ category: product.category_slug }).filter((p) => p.id !== product.id).slice(0, 4),
  });
});

// Marktpartnersuche (Anbieterverzeichnis)
router.get('/anbieter', requireBrowse, (req, res) => {
  const filters = { q: req.query.q || '', country: req.query.country || '', certification: req.query.certification || '' };
  res.render('suppliers', { title: 'Anbieter', suppliers: catalog.searchSuppliers(filters), countries: catalog.supplierCountries(), filters });
});

router.get('/anbieter/:slug', requireBrowse, (req, res) => {
  const supplier = catalog.getSupplierBySlug(req.params.slug);
  if (!supplier) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Dieser Anbieter existiert nicht.' });
  res.render('supplier', { title: supplier.name, supplier, products: products.search({ supplier: supplier.slug }) });
});

// Produktberater: Präferenzen -> passende Produkte mit Punktwert
router.get('/berater', requireBrowse, (req, res) => {
  const q = req.query;
  const submitted = q.go === '1';
  const prefs = {
    keywords: q.keywords || '',
    category_id: toInt(q.category_id, 0) || null,
    object_type: TYPE_KEYS.includes(q.object_type) ? q.object_type : '',
    max_price_cents: parseMoney(q.max_price),
    max_delivery_days: toInt(q.max_delivery_days, 0) || null,
    quality: q.quality || '',
  };
  res.render('advisor', {
    title: 'Produktberater',
    prefs, query: q, submitted,
    results: submitted ? matching.match(products.search({}), prefs) : [],
    categories: catalog.listCategories(),
  });
});

// Bestellung ansehen (Eigentümer, oder Gast mit Freigabe in der Session)
function viewableOrder(req) {
  const order = orders.getByNumber(req.params.number);
  const allowed = order && ((req.customer && order.customer_id === req.customer.id) || (req.session.viewableOrders || []).includes(order.order_number));
  return allowed ? order : null;
}
const orderNotFound = (res) => res.status(404).render('error', { title: 'Nicht gefunden', message: 'Bestellung nicht gefunden.' });

router.get('/bestellung/:number', (req, res) => {
  const order = viewableOrder(req);
  if (!order) return orderNotFound(res);
  res.render('order', {
    title: `Bestellung ${order.order_number}`, order, ORDER_STATUS, PAYMENT_STATUS,
    justPlaced: req.query.neu === '1',
    cancellableQty: (item) => orders.cancellableQty(order, item, 'customer'),
  });
});

// Stornierung einzelner Positionen durch den Kunden (nur physische Produkte, siehe orders.cancelItem)
router.post('/bestellung/:number/stornieren', (req, res) => {
  const order = viewableOrder(req);
  if (!order) return orderNotFound(res);
  try {
    orders.cancelItem(order.id, toInt(req.body.item_id), toInt(req.body.quantity, 0), {
      by: 'customer', actor: `Kunde (${order.email})`, reason: String(req.body.reason || '').trim().slice(0, 200),
    });
    req.flash('success', 'Die Position wurde storniert.');
  } catch (err) {
    req.flash('error', err.message);
  }
  res.redirect(`/bestellung/${order.order_number}`);
});

// Bestellstatus-Abfrage für Gäste (Bestellnummer + E-Mail)
router.get('/bestellstatus', (req, res) => res.render('order-lookup', { title: 'Bestellstatus', error: null, values: {} }));
router.post('/bestellstatus', (req, res) => {
  const order = orders.getByNumber(String(req.body.order_number || '').trim().toUpperCase());
  if (!order || order.email.toLowerCase() !== String(req.body.email || '').trim().toLowerCase()) {
    return res.render('order-lookup', { title: 'Bestellstatus', error: 'Keine Bestellung mit diesen Angaben gefunden.', values: req.body });
  }
  (req.session.viewableOrders ||= []).push(order.order_number);
  res.redirect(`/bestellung/${order.order_number}`);
});

// Download digitaler Güter (nur nach Zahlungseingang)
router.get('/download/:token', (req, res) => {
  const item = orders.findDownload(req.params.token);
  if (!item || !item.download_file) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Download nicht gefunden.' });
  if (item.payment_status !== 'paid' || item.order_status === 'cancelled') {
    return res.status(403).render('error', { title: 'Noch nicht verfügbar', message: 'Der Download wird nach Zahlungseingang freigeschaltet.' });
  }
  res.download(path.join(config.DOWNLOAD_DIR, path.basename(item.download_file)), `${item.sku}${path.extname(item.download_file)}`);
});

// Rechtstexte
const PAGES = {
  agb: ['Allgemeine Geschäftsbedingungen', 'terms_text'],
  widerruf: ['Widerrufsbelehrung', 'withdrawal_text'],
  datenschutz: ['Datenschutzerklärung', 'privacy_text'],
  impressum: ['Impressum', 'imprint_text'],
};
router.get('/seite/:page', (req, res, next) => {
  const page = PAGES[req.params.page];
  if (!page) return next();
  res.render('page', { title: page[0], body: res.locals.settings[page[1]] });
});

module.exports = router;
