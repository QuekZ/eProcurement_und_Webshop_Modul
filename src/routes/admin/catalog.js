// Admin: Kategorien, Anbieter (Marktpartner) und FAQ pflegen.
const express = require('express');
const catalog = require('../../domain/catalog');
const support = require('../../domain/support');
const { toInt } = require('../../utils/format');

const router = express.Router();

const handle = (redirect, fn) => (req, res) => {
  try {
    fn(req);
    req.flash('success', 'Gespeichert.');
  } catch (err) {
    req.flash('error', /UNIQUE/.test(err.message) ? 'Dieser Name/Slug ist bereits vergeben.' : err.message);
  }
  res.redirect(redirect);
};

// ---------- Kategorien ----------
router.get('/kategorien', (req, res) => {
  const editing = req.query.edit ? catalog.getCategory(toInt(req.query.edit)) : null;
  res.render('admin/categories', { title: 'Kategorien', items: catalog.listCategories(), editing });
});
router.post('/kategorien', handle('/admin/kategorien', (req) => {
  if (!req.body.name) throw new Error('Name ist ein Pflichtfeld.');
  catalog.saveCategory(toInt(req.body.id) || null, req.body);
}));
router.post('/kategorien/:id/loeschen', handle('/admin/kategorien', (req) => catalog.deleteCategory(toInt(req.params.id))));

// ---------- Anbieter ----------
router.get('/anbieter', (req, res) => {
  res.render('admin/suppliers/list', { title: 'Anbieter / Marktpartner', items: catalog.searchSuppliers({ q: req.query.q }), q: req.query.q || '' });
});
router.get('/anbieter/neu', (req, res) => res.render('admin/suppliers/form', { title: 'Neuer Anbieter', item: {} }));
router.get('/anbieter/:id', (req, res) => {
  const item = catalog.getSupplier(toInt(req.params.id));
  if (!item) return res.redirect('/admin/anbieter');
  res.render('admin/suppliers/form', { title: `Anbieter: ${item.name}`, item });
});
router.post(['/anbieter/neu', '/anbieter/:id'], (req, res) => {
  try {
    if (!req.body.name) throw new Error('Name ist ein Pflichtfeld.');
    catalog.saveSupplier(req.params.id ? toInt(req.params.id) : null, req.body);
    req.flash('success', 'Anbieter gespeichert.');
    res.redirect('/admin/anbieter');
  } catch (err) {
    req.flash('error', /UNIQUE/.test(err.message) ? 'Ein Anbieter mit diesem Namen existiert bereits.' : err.message);
    res.redirect(req.originalUrl);
  }
});
router.post('/anbieter/:id/loeschen', handle('/admin/anbieter', (req) => catalog.deleteSupplier(toInt(req.params.id))));

// ---------- FAQ (Customer Care Self-Service) ----------
router.get('/faq', (req, res) => {
  const faqs = support.listFaqs();
  res.render('admin/faqs', { title: 'FAQ', items: faqs, editing: faqs.find((f) => f.id === toInt(req.query.edit)) || null });
});
router.post('/faq', handle('/admin/faq', (req) => support.saveFaq(toInt(req.body.id) || null, req.body)));
router.post('/faq/:id/loeschen', handle('/admin/faq', (req) => support.deleteFaq(toInt(req.params.id))));

module.exports = router;
