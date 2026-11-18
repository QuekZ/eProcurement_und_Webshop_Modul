const router = require('express').Router();
const { db } = require('../db/db');
const catalog = require('../services/catalog');
const matching = require('../services/matching');
const games = require('../services/games');
const { visibleLevels } = require('../services/access');

router.get('/', async (req, res) => {
  const products = await catalog.search({}, req.level);
  const prefs = matching.parsePreferences(req.user);
  const segments = await db('products').where('active', true).select('access_level').count({ count: '*' }).groupBy('access_level');
  res.render('home', {
    title: 'Start',
    // Im Trend: Game-Codes mit den höchsten Rabatten; Vorbestellungen: noch nicht erschienene Spiele.
    // Jedes Spiel nur einmal (SKU-Präfix = Spiel), nicht je Plattform.
    trending: products.filter((p) => p.object_type === 'digital' && p.access_level === 'open' && !p.preorder)
      .sort((a, b) => b.discount_pct - a.discount_pct)
      .filter((p, i, all) => all.findIndex((q) => q.sku.split('-')[0] === p.sku.split('-')[0]) === i).slice(0, 6),
    preorders: products.filter((p) => p.preorder && p.access_level === 'open').slice(0, 6),
    // Banner „Bald verfügbar“: das nächste erscheinende Spiel (Game-Code-Edition)
    spotlight: products.filter((p) => p.preorder && p.access_level === 'open' && p.object_type === 'digital' && p.cover)
      .sort((a, b) => a.days_to_release - b.days_to_release)[0] || null,
    bodyClass: 'home',
    // Jedes Spiel nur einmal (beste Edition), drei Empfehlungen
    recommendations: matching.rank(products, prefs, products.length)
      .filter((p, i, all) => all.findIndex((q) => q.sku.split('-')[0] === p.sku.split('-')[0]) === i).slice(0, 3),
    hasPrefs: Boolean(prefs),
    segments: Object.fromEntries(segments.map((s) => [s.access_level, Number(s.count)])),
    visible: visibleLevels(req.level),
  });
});

// Pflichtangaben nach deutschem Recht (Inhalte in src/views/legal/).
const LEGAL = { impressum: 'Impressum', agb: 'AGB', datenschutz: 'Datenschutzerklärung', widerruf: 'Widerrufsbelehrung', 'versand-zahlung': 'Versand & Zahlung' };
Object.entries(LEGAL).forEach(([slug, title]) => router.get(`/${slug}`, (req, res) => res.render(`legal/${slug}`, { title })));

router.get('/produkte', async (req, res) => {
  const products = await catalog.search(req.query, req.level);
  const options = await catalog.filterOptions();
  const platform = options.categories.find((c) => String(c.id) === String(req.query.category));
  const title = req.query.deals ? 'Deals' : (platform ? `${platform.name}-Spiele` : 'Alle Spiele');
  res.render('products', { title, products, query: req.query, ...options });
});

router.get('/produkte/:id', async (req, res, next) => {
  const product = await catalog.getProduct(req.params.id, req.level);
  if (!product) return next();
  const supplier = catalog.publicSupplier(await db('suppliers').where({ id: product.supplier_id }).first(), req.user);
  const prefs = matching.parsePreferences(req.user);
  const key = games.keyOf(product.sku);
  const all = await catalog.search({}, req.level);
  // Varianten = dasselbe Spiel auf anderen Plattformen / in anderen Editionen (Großkunden-Pakete heißen anders).
  const variants = all.filter((p) => games.keyOf(p.sku) === key && p.name === product.name);
  // Ähnlich: andere Spiele auf derselben Plattform, jedes nur einmal
  const related = all.filter((p) => p.category_id === product.category_id && games.keyOf(p.sku) !== key && p.object_type === product.object_type)
    .filter((p, i, list) => list.findIndex((q) => games.keyOf(q.sku) === games.keyOf(p.sku)) === i).slice(0, 3);
  const reviews = await games.reviews(key);
  res.render('product', {
    title: product.name,
    product,
    supplier,
    related,
    variants,
    platforms: (await catalog.filterOptions()).categories.sort((a, b) => a.id - b.id),
    info: games.info(key),
    gallery: games.gallery(key),
    reviews,
    myReview: req.user ? reviews.list.find((r) => r.user_id === req.user.id) : null,
    match: prefs ? matching.score(product, prefs) : null,
  });
});

// Bewertung abgeben oder ändern – nur mit Konto.
router.post('/produkte/:id/bewertungen', async (req, res, next) => {
  const product = await catalog.getProduct(req.params.id, req.level);
  if (!product) return next();
  const back = `/produkte/${product.id}#bewertungen`;
  if (!req.user) {
    req.session.flash = { type: 'info', text: 'Bitte melde dich an, um eine Bewertung abzugeben.' };
    return res.redirect(`/login?next=${encodeURIComponent(`/produkte/${product.id}`)}`);
  }
  try {
    await games.saveReview(games.keyOf(product.sku), req.user.id, req.body.rating, req.body.body);
    req.session.flash = { type: 'success', text: 'Danke für deine Bewertung!' };
  } catch (err) {
    req.session.flash = { type: 'error', text: err.message };
  }
  res.redirect(back);
});

module.exports = router;
