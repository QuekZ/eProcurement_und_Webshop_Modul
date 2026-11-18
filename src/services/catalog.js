// Informations- & Suchfunktionen: Bereitstellung von Markt- und Produktdaten.
const fs = require('fs');
const path = require('path');
const { db } = require('../db/db');
const { visibleLevels } = require('./access');

const OBJECT_TYPES = {
  digital: 'Game-Code ohne physische Box',
  semi_digital: 'Box mit Game-Code',
  physical: 'Box mit CD',
};

const QUALITY_RANK = { Basic: 1, Standard: 2, Premium: 3 };

// Cover-Bilder liegen als public/img/covers/<SKU-Präfix>.jpg (z. B. MHW.jpg für MHW-PS5-D).
const COVER_DIR = path.join(__dirname, '..', '..', 'public', 'img', 'covers');
const COVERS = new Set(fs.existsSync(COVER_DIR) ? fs.readdirSync(COVER_DIR).filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)) : []);

function baseQuery(level) {
  return db('products as p')
    .leftJoin('categories as c', 'c.id', 'p.category_id')
    .leftJoin('suppliers as s', 's.id', 'p.supplier_id')
    .select('p.*', 'c.name as category_name', 's.name as supplier_name')
    .where('p.active', true)
    .whereIn('p.access_level', visibleLevels(level));
}

// Erscheinungsdatum als lokales Datum (ohne Zeitzonen-Verschiebung von "YYYY-MM-DD").
function releaseDate(value) {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
}

// "In 5 Tagen" / "Morgen" im laufenden Monat, sonst das Datum, z. B. "9. Dezember 2026".
function releaseLabel(release, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((release - today) / 864e5);
  const sameMonth = release.getFullYear() === today.getFullYear() && release.getMonth() === today.getMonth();
  if (sameMonth && days === 1) return 'Morgen';
  if (sameMonth) return `In ${days} Tagen`;
  return release.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
}

function parse(product) {
  if (!product) return product;
  const price = Number(product.price);
  const listPrice = product.list_price ? Number(product.list_price) : null;
  const release = releaseDate(product.release_date);
  const today = new Date();
  const daysToRelease = release ? Math.round((release - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 864e5) : null;
  return {
    ...product,
    price,
    specs: product.specs ? JSON.parse(product.specs) : {},
    cover: COVERS.has(String(product.sku).split('-')[0]) ? `/img/covers/${String(product.sku).split('-')[0]}.jpg` : null,
    discount_pct: listPrice > price ? Math.round((1 - price / listPrice) * 100) : 0,
    preorder: daysToRelease !== null && daysToRelease > 0,
    days_to_release: daysToRelease,
    release_label: daysToRelease > 0 ? releaseLabel(release, today) : null,
  };
}

async function search(params, level) {
  const q = baseQuery(level);
  if (params.q) {
    const term = `%${params.q.toLowerCase()}%`;
    q.where((w) => w
      .whereRaw('lower(p.name) like ?', [term])
      .orWhereRaw('lower(p.description) like ?', [term])
      .orWhereRaw('lower(p.sku) like ?', [term])
      .orWhereRaw('lower(p.usage_purpose) like ?', [term])
      .orWhereRaw('lower(p.specs) like ?', [term]));
  }
  if (params.category) q.where('p.category_id', params.category);
  if (params.type) q.where('p.object_type', params.type);
  if (params.supplier) q.where('p.supplier_id', params.supplier);
  if (params.quality) q.where('p.quality', params.quality);
  if (params.min_price) q.where('p.price', '>=', Number(params.min_price));
  if (params.max_price) q.where('p.price', '<=', Number(params.max_price));
  if (params.negotiable) q.where('p.negotiable', true);
  if (params.in_stock) q.where('p.stock', '>', 0);
  if (params.deals) q.whereRaw('p.list_price > p.price');

  const sorts = {
    price_asc: ['p.price', 'asc'],
    price_desc: ['p.price', 'desc'],
    name: ['p.name', 'asc'],
    delivery: ['p.delivery_days', 'asc'],
  };
  const [col, dir] = sorts[params.sort] || ['p.name', 'asc'];
  q.orderBy(col, dir);
  return (await q).map(parse);
}

async function getProduct(id, level) {
  return parse(await baseQuery(level).where('p.id', id).first());
}

// Bonitätsdaten sind intern: Nicht-Admins bekommen nur die öffentlichen Firmenangaben.
function publicSupplier(supplier, user) {
  if (!supplier || (user && user.role === 'admin')) return supplier;
  const { credit_rating, credit_score, ...rest } = supplier;
  return rest;
}

async function filterOptions() {
  return {
    categories: await db('categories').orderBy('name'),
    suppliers: await db('suppliers').orderBy('name'),
  };
}

module.exports = { OBJECT_TYPES, QUALITY_RANK, search, getProduct, filterOptions, parse, publicSupplier, releaseLabel };
