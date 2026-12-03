// Kategorien und Anbieter (Marktpartner).
// ANFORDERUNG: Informations- & Suchfunktionen -> "gezielte Marktpartnersuche" (searchSuppliers)
const { one, all, run, insert, update } = require('../db/database');
const { slugify } = require('../utils/format');

// ---------- Kategorien ----------
const listCategories = () =>
  all(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1) AS product_count
       FROM categories c ORDER BY sort_order, name`);

const getCategory = (id) => one('SELECT * FROM categories WHERE id = ?', id);

function saveCategory(id, data) {
  const row = {
    name: data.name.trim(),
    slug: slugify(data.slug || data.name),
    description: data.description || null,
    sort_order: parseInt(data.sort_order, 10) || 0,
  };
  if (id) update('categories', id, row);
  else id = insert('categories', row);
  return id;
}

const deleteCategory = (id) => run('DELETE FROM categories WHERE id = ?', id);

// ---------- Anbieter / Marktpartner ----------
function searchSuppliers({ q, country, certification } = {}) {
  const where = [];
  const params = [];
  if (q) {
    where.push('(s.name LIKE ? OR s.description LIKE ? OR s.city LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (country) { where.push('s.country = ?'); params.push(country); }
  if (certification) { where.push('s.certifications LIKE ?'); params.push(`%${certification}%`); }
  return all(
    `SELECT s.*, (SELECT COUNT(*) FROM products p WHERE p.supplier_id = s.id AND p.active = 1) AS product_count
     FROM suppliers s ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY s.rating DESC, s.name`,
    ...params,
  );
}

const supplierCountries = () => all("SELECT DISTINCT country FROM suppliers WHERE country IS NOT NULL AND country != '' ORDER BY country").map((r) => r.country);
const getSupplier = (id) => one('SELECT * FROM suppliers WHERE id = ?', id);
const getSupplierBySlug = (slug) => one('SELECT * FROM suppliers WHERE slug = ?', slug);

function saveSupplier(id, data) {
  const row = {
    name: data.name.trim(),
    slug: slugify(data.slug || data.name),
    description: data.description || null,
    city: data.city || null,
    country: data.country || null,
    website: data.website || null,
    email: data.email || null,
    certifications: data.certifications || null,
    rating: data.rating === '' || data.rating == null ? null : Number(String(data.rating).replace(',', '.')),
  };
  if (id) update('suppliers', id, row);
  else id = insert('suppliers', row);
  return id;
}

const deleteSupplier = (id) => run('DELETE FROM suppliers WHERE id = ?', id);

module.exports = {
  listCategories, getCategory, saveCategory, deleteCategory,
  searchSuppliers, supplierCountries, getSupplier, getSupplierBySlug, saveSupplier, deleteSupplier,
};
