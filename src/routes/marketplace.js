// Verhandlungen: eigene Spiele verkaufen (an den Shop oder auf dem Marktplatz), bieten und direkt kaufen.
const router = require('express').Router();
const multer = require('multer');
const { db } = require('../db/db');
const market = require('../services/marketplace');
const { requireLogin } = require('../middleware/auth');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 5, fields: 20 } }).array('photos', 5);
const UPLOAD_ERRORS = {
  LIMIT_FILE_SIZE: 'Ein Foto ist größer als 5 MB.',
  LIMIT_FILE_COUNT: 'Bitte höchstens 5 Fotos hochladen.',
  LIMIT_UNEXPECTED_FILE: 'Bitte höchstens 5 Fotos hochladen.',
};

async function platforms() {
  return db('categories').orderBy('id');
}

// Marktplatz: freigegebene Spiele anderer Kunden
router.get('/', async (req, res) => {
  const q = market.baseList().where('l.status', 'marktplatz').orderBy('l.updated_at', 'desc');
  if (req.query.category) q.where('l.category_id', req.query.category);
  if (req.query.q) q.whereRaw('lower(l.title) like ?', [`%${String(req.query.q).toLowerCase()}%`]);
  res.render('marketplace/index', { title: 'Marktplatz', list: await market.withCovers(await q), query: req.query, platforms: await platforms() });
});

router.get('/verkaufen', requireLogin, async (req, res) => {
  res.render('marketplace/new', { title: 'Spiel verkaufen', platforms: await platforms(), form: {} });
});

router.post('/verkaufen', requireLogin, (req, res) => {
  upload(req, res, async (err) => {
    const fail = async (message) => res.status(400).render('marketplace/new', { title: 'Spiel verkaufen', platforms: await platforms(), form: req.body || {}, error: message });
    if (err) return fail(UPLOAD_ERRORS[err.code] || 'Upload fehlgeschlagen.');
    try {
      const id = await market.create(req.user.id, req.body, req.files);
      req.session.flash = { type: 'success', text: 'Dein Spiel wurde dem Shop angeboten. Wir melden uns mit einer Entscheidung.' };
      res.redirect(`/marktplatz/${id}`);
    } catch (e) {
      await fail(e.message);
    }
  });
});

// Eigene Angebote, eigene Preisvorschläge und Käufe
router.get('/meine', requireLogin, async (req, res) => {
  const mine = await market.withCovers(await market.baseList().where('l.seller_id', req.user.id).orderBy('l.updated_at', 'desc'));
  const myBids = await db('listing_bids as b').join('listings as l', 'l.id', 'b.listing_id')
    .select('b.*', 'l.title', 'l.status as listing_status', 'l.asking_price').where('b.user_id', req.user.id).orderBy('b.created_at', 'desc');
  const purchases = await market.withCovers(await market.baseList().where('l.buyer_id', req.user.id).orderBy('l.updated_at', 'desc'));
  const openBids = await db('listing_bids as b').join('listings as l', 'l.id', 'b.listing_id')
    .where({ 'l.seller_id': req.user.id, 'b.status': 'offen' }).count({ n: '*' }).first();
  res.render('marketplace/mine', { title: 'Meine Angebote & Gebote', mine, myBids, purchases, openBids: Number(openBids.n) });
});

router.get('/:id', async (req, res, next) => {
  const listing = await market.get(Number(req.params.id));
  if (!listing || !market.canView(listing, req.user)) return next();
  const isSeller = Boolean(req.user && req.user.id === listing.seller_id);
  const isAdmin = Boolean(req.user && req.user.role === 'admin');
  const allBids = await market.bids(listing.id);
  res.render('marketplace/show', {
    title: listing.title,
    listing,
    isSeller,
    isAdmin,
    messages: isSeller || isAdmin ? await market.messages(listing.id) : [],
    bids: isSeller || isAdmin ? allBids : allBids.filter((b) => req.user && b.user_id === req.user.id),
    openBidCount: allBids.filter((b) => b.status === 'offen').length,
  });
});

// Aktionen von Verkäufer und Käufern; Rechte prüft der Service (seller_id) bzw. hier (eingeloggt)
router.post('/:id/aktion', requireLogin, async (req, res) => {
  const id = Number(req.params.id);
  const { action } = req.body;
  const actions = {
    accept_offer: () => market.sellerAcceptOffer(id, req.user.id),
    reply: () => market.sellerReply(id, req.user.id, req.body.price, req.body.message),
    withdraw: () => market.withdraw(id, req.user.id),
    buy: () => market.buyNow(id, req.user),
    bid: () => market.bid(id, req.user, req.body.amount, req.body.message),
    accept_bid: () => market.acceptBid(id, req.user.id, Number(req.body.bid_id)),
    reject_bid: () => market.rejectBid(id, req.user.id, Number(req.body.bid_id)),
  };
  const done = {
    accept_offer: 'Verkauft! Der Shop kauft dein Spiel zum vereinbarten Preis an.',
    reply: 'Deine Antwort wurde an den Shop gesendet.',
    withdraw: 'Angebot zurückgezogen.',
    buy: 'Gekauft! Du findest das Spiel unter „Meine Angebote & Gebote“. (Demo – es fließt kein Geld.)',
    bid: 'Dein Preisvorschlag wurde an den Verkäufer gesendet.',
    accept_bid: 'Preisvorschlag angenommen – dein Spiel ist verkauft.',
    reject_bid: 'Preisvorschlag abgelehnt.',
  };
  try {
    if (!actions[action]) throw new Error('Unbekannte Aktion.');
    await actions[action]();
    req.session.flash = { type: 'success', text: done[action] };
  } catch (err) {
    req.session.flash = { type: 'error', text: err.message };
  }
  res.redirect(`/marktplatz/${id}`);
});

module.exports = router;
