// Admin: Produkte anlegen, bearbeiten, löschen (inkl. Bild, Download-Datei, Spezifikationen, Staffelpreise).
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const config = require('../../config');
const products = require('../../domain/products');
const catalog = require('../../domain/catalog');
const { TYPE_KEYS } = require('../../domain/objectTypes');
const { productUpload } = require('../../middleware/upload');
const { verifyCsrf } = require('../../middleware/security');
const { parseMoney, centsToInput, toInt } = require('../../utils/format');

const router = express.Router();

router.get('/', (req, res) => {
  const filters = { q: req.query.q || '', type: TYPE_KEYS.includes(req.query.type) ? req.query.type : '', sort: 'name' };
  res.render('admin/products/list', { title: 'Produkte', items: products.search(filters, { includeInactive: true }), filters });
});

function renderForm(res, product, error = null) {
  res.render('admin/products/form', {
    title: product.id ? `Produkt bearbeiten: ${product.name}` : 'Neues Produkt',
    product,
    categories: catalog.listCategories(),
    suppliers: catalog.searchSuppliers(),
    error,
  });
}

// Formularwerte für ein bestehendes Produkt
function toFormValues(p) {
  return {
    ...p,
    price: centsToInput(p.price_cents),
    specs_text: products.specsToText(p.specifications),
    tiers_text: products.getTiers(p.id).map((t) => `${t.min_qty} = ${centsToInput(t.price_cents)}`).join('\n'),
  };
}

router.get('/neu', (req, res) => renderForm(res, { object_type: 'physical', active: 1, delivery_days: 3, min_order_qty: 1, stock: 0 }));

router.get('/:id', (req, res) => {
  const product = products.getById(toInt(req.params.id));
  if (!product) return res.redirect('/admin/produkte');
  renderForm(res, toFormValues(product));
});

const removeFile = (dir, name) => { if (name) fs.rm(path.join(dir, path.basename(name)), { force: true }, () => {}); };

// Upload zuerst (multipart), danach CSRF prüfen
router.post(['/neu', '/:id'], (req, res, next) => {
  productUpload(req, res, (err) => {
    if (err) { req.flash('error', err.message); return res.redirect(req.originalUrl); }
    next();
  });
}, verifyCsrf, (req, res) => {
  const id = req.params.id ? toInt(req.params.id) : null;
  const existing = id ? products.getById(id) : null;
  const b = req.body;
  const files = req.files || {};
  try {
    if (!b.name || !b.sku) throw new Error('Name und Artikelnummer (SKU) sind Pflichtfelder.');
    const price = parseMoney(b.price);
    if (price == null || price < 0) throw new Error('Bitte einen gültigen Preis angeben.');
    if (!TYPE_KEYS.includes(b.object_type)) throw new Error('Bitte eine Produktart wählen.');

    const data = {
      sku: b.sku.trim(),
      name: b.name.trim(),
      slug: b.slug || null,
      short_description: b.short_description || null,
      description: b.description || null,
      object_type: b.object_type,
      category_id: toInt(b.category_id) || null,
      supplier_id: toInt(b.supplier_id) || null,
      price_cents: price,
      stock: toInt(b.stock, 0),
      weight_grams: toInt(b.weight_grams) || null,
      specifications: JSON.stringify(products.specsFromText(b.specs_text)),
      intended_use: b.intended_use || null,
      quality: b.quality || null,
      delivery_days: toInt(b.delivery_days, 0),
      negotiable: b.negotiable === '1',
      min_order_qty: Math.max(1, toInt(b.min_order_qty, 1)),
      active: b.active === '1',
    };
    if (files.image) { data.image = files.image[0].filename; removeFile(config.UPLOAD_DIR, existing?.image); }
    else if (b.remove_image === '1') { data.image = null; removeFile(config.UPLOAD_DIR, existing?.image); }
    if (files.download_file) { data.download_file = files.download_file[0].filename; removeFile(config.DOWNLOAD_DIR, existing?.download_file); }

    const savedId = products.save(id, data, products.tiersFromText(b.tiers_text, parseMoney));
    req.flash('success', `Produkt „${data.name}“ gespeichert.`);
    res.redirect(`/admin/produkte/${savedId}`);
  } catch (err) {
    const message = /UNIQUE constraint failed: products.sku/.test(err.message) ? 'Diese Artikelnummer (SKU) ist bereits vergeben.' : err.message;
    renderForm(res, { ...existing, ...b, id }, message);
  }
});

router.post('/:id/loeschen', (req, res) => {
  const product = products.getById(toInt(req.params.id));
  if (product) {
    products.remove(product.id);
    removeFile(config.UPLOAD_DIR, product.image);
    req.flash('success', `Produkt „${product.name}“ gelöscht.`);
  }
  res.redirect('/admin/produkte');
});

module.exports = router;
