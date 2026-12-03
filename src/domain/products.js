// Produkte: Suche, Filter, Pflege.
// ANFORDERUNG: Informations- & Suchfunktionen -> "Bereitstellung von Markt- und Produktdaten"
// ANFORDERUNG: Informationsklasse "Produktinformationen" -> Spezifikationen, Verwendungszweck, Qualität, Preise
const { one, all, run, insert, update, transaction } = require('../db/database');
const { slugify, nowSql } = require('../utils/format');

const BASE_SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug,
         s.name AS supplier_name, s.slug AS supplier_slug
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN suppliers s ON s.id = p.supplier_id`;

const SORTS = {
  relevance: 'p.name COLLATE NOCASE',
  price_asc: 'p.price_cents ASC',
  price_desc: 'p.price_cents DESC',
  newest: 'p.created_at DESC, p.id DESC',
  name: 'p.name COLLATE NOCASE',
};

// Volltextsuche + Filter. Alle Filter sind optional.
function search(filters = {}, { includeInactive = false } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('p.active = 1');
  if (filters.q) {
    // Jedes Suchwort muss irgendwo vorkommen (Name, Beschreibung, SKU, Spezifikationen, Verwendungszweck)
    for (const word of String(filters.q).trim().split(/\s+/).filter(Boolean)) {
      where.push('(p.name LIKE ? OR p.short_description LIKE ? OR p.description LIKE ? OR p.sku LIKE ? OR p.specifications LIKE ? OR p.intended_use LIKE ?)');
      params.push(...Array(6).fill(`%${word}%`));
    }
  }
  if (filters.category) { where.push('c.slug = ?'); params.push(filters.category); }
  if (filters.supplier) { where.push('s.slug = ?'); params.push(filters.supplier); }
  if (filters.type) { where.push('p.object_type = ?'); params.push(filters.type); }
  if (filters.minPrice != null) { where.push('p.price_cents >= ?'); params.push(filters.minPrice); }
  if (filters.maxPrice != null) { where.push('p.price_cents <= ?'); params.push(filters.maxPrice); }
  if (filters.inStock) where.push("(p.object_type = 'digital' OR p.stock > 0)");
  if (filters.negotiable) where.push('p.negotiable = 1');

  const order = SORTS[filters.sort] || SORTS.relevance;
  return all(`${BASE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`, ...params);
}

const getById = (id) => one(`${BASE_SELECT} WHERE p.id = ?`, id);
const getBySlug = (slug) => one(`${BASE_SELECT} WHERE p.slug = ? AND p.active = 1`, slug);
const latest = (limit = 8) => all(`${BASE_SELECT} WHERE p.active = 1 ORDER BY p.created_at DESC, p.id DESC LIMIT ?`, limit);
const getTiers = (productId) => all('SELECT * FROM price_tiers WHERE product_id = ? ORDER BY min_qty', productId);

// Spezifikationen werden als JSON-Objekt gespeichert, im Admin als Zeilen "Schlüssel: Wert" gepflegt.
function parseSpecs(json) {
  try { return JSON.parse(json || '{}'); } catch { return {}; }
}
function specsFromText(text) {
  const specs = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx > 0) specs[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return specs;
}
const specsToText = (json) => Object.entries(parseSpecs(json)).map(([k, v]) => `${k}: ${v}`).join('\n');

// Staffelpreise im Admin als Zeilen "Menge = Preis", z. B. "10 = 17,90"
function tiersFromText(text, parseMoney) {
  const tiers = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const [qty, price] = line.split('=').map((s) => s && s.trim());
    const minQty = parseInt(qty, 10);
    const cents = parseMoney(price);
    if (minQty > 1 && cents != null) tiers.push({ min_qty: minQty, price_cents: cents });
  }
  return tiers;
}

function uniqueSlug(base, ignoreId) {
  let slug = slugify(base);
  let i = 2;
  while (one('SELECT id FROM products WHERE slug = ? AND id IS NOT ?', slug, ignoreId || null)) slug = `${slugify(base)}-${i++}`;
  return slug;
}

// Anlegen oder Aktualisieren inkl. Staffelpreise (in einer Transaktion)
function save(id, data, tiers = []) {
  return transaction(() => {
    const row = { ...data, slug: uniqueSlug(data.slug || data.name, id), updated_at: nowSql() };
    if (id) update('products', id, row);
    else id = insert('products', row);
    run('DELETE FROM price_tiers WHERE product_id = ?', id);
    for (const t of tiers) insert('price_tiers', { product_id: id, min_qty: t.min_qty, price_cents: t.price_cents });
    return id;
  });
}

const remove = (id) => run('DELETE FROM products WHERE id = ?', id);
const lowStock = (threshold = 5) =>
  all("SELECT * FROM products WHERE active = 1 AND object_type != 'digital' AND stock <= ? ORDER BY stock", threshold);

module.exports = {
  search, getById, getBySlug, latest, getTiers, save, remove, lowStock,
  parseSpecs, specsFromText, specsToText, tiersFromText, SORTS,
};
