// Ankauf & Marktplatz: Statuswechsel, Verhandlung mit dem Shop, Gebote und Direktkauf.
// Jeder Wechsel prüft den aktuellen Status in der Datenbank (where status = …), damit zwei
// gleichzeitige Käufe oder Annahmen nicht beide durchgehen.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db } = require('../db/db');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'public', 'uploads', 'listings');
const UPLOAD_URL = '/uploads/listings';
const MAX_PRICE = 10000;

const STATUS_LABELS = {
  angeboten: 'Dem Shop angeboten', gegenangebot: 'Gegenangebot vom Shop', angekauft: 'Vom Shop angekauft',
  marktplatz: 'Auf dem Marktplatz', verkauft: 'Verkauft', abgelehnt: 'Abgelehnt', zurueckgezogen: 'Zurückgezogen',
};
const CONDITIONS = { neu: 'Neu / versiegelt', wie_neu: 'Wie neu', gebraucht: 'Gebraucht' };
// Ein Code lässt sich nur einmal einlösen: „gebraucht“ gibt es nur bei der Box mit CD.
const CONDITIONS_BY_TYPE = {
  digital: ['neu'],
  semi_digital: ['neu', 'wie_neu'],
  physical: ['neu', 'wie_neu', 'gebraucht'],
};
const PUBLIC = ['marktplatz', 'verkauft'];
const OPEN_FOR_SHOP = ['angeboten', 'gegenangebot'];

function price(value, label = 'Preis') {
  const n = Math.round(Number(String(value).replace(',', '.')) * 100) / 100;
  if (!Number.isFinite(n) || n < 1 || n > MAX_PRICE) throw new Error(`${label}: bitte einen Betrag zwischen 1 € und ${MAX_PRICE} € angeben.`);
  return n;
}

// Bild anhand der ersten Bytes erkennen – der vom Browser gemeldete Typ ist nicht vertrauenswürdig.
function imageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function validateImages(files = []) {
  return files.map((f) => {
    const ext = imageType(f.buffer);
    if (!ext) throw new Error(`„${f.originalname}“ ist kein JPG-, PNG- oder WebP-Bild.`);
    return { buffer: f.buffer, ext };
  });
}

function saveImages(images) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  return images.map(({ buffer, ext }) => {
    const file = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buffer);
    return file;
  });
}

async function create(sellerId, body, files) {
  const title = String(body.title || '').trim();
  if (title.length < 2 || title.length > 100) throw new Error('Bitte einen Spieltitel (2–100 Zeichen) angeben.');
  const category = await db('categories').where({ id: Number(body.category_id) }).first();
  if (!category) throw new Error('Bitte eine Plattform wählen.');
  const allowed = CONDITIONS_BY_TYPE[body.object_type];
  if (!allowed) throw new Error('Bitte eine Edition wählen.');
  const condition = body.condition || allowed[0];
  if (!allowed.includes(condition)) {
    throw new Error(body.object_type === 'digital'
      ? 'Game-Codes können nur neu (nicht eingelöst) verkauft werden – ein eingelöster Code funktioniert nicht mehr.'
      : 'Boxen mit Game-Code können nicht als „gebraucht“ verkauft werden – der Code muss unbenutzt sein. Gebraucht geht nur bei der Box mit CD.');
  }
  const description = String(body.description || '').trim();
  if (description.length > 2000) throw new Error('Die Beschreibung darf höchstens 2000 Zeichen lang sein.');
  const askingPrice = price(body.asking_price, 'Wunschpreis');
  const images = validateImages(files);

  const stored = saveImages(images);
  const [row] = await db('listings').insert({
    seller_id: sellerId, title, category_id: category.id, object_type: body.object_type, condition, description, asking_price: askingPrice,
  }).returning('id');
  const id = typeof row === 'object' ? row.id : row;
  if (stored.length) await db('listing_images').insert(stored.map((file, sort) => ({ listing_id: id, file, sort })));
  await db('listing_messages').insert({ listing_id: id, author: 'verkaeufer', price: askingPrice, message: 'Angebot eingestellt.' });
  return id;
}

async function get(id) {
  const listing = await db('listings as l')
    .leftJoin('categories as c', 'c.id', 'l.category_id')
    .join('users as u', 'u.id', 'l.seller_id')
    .leftJoin('users as b', 'b.id', 'l.buyer_id')
    .select('l.*', 'c.name as platform', 'u.name as seller_name', 'b.name as buyer_name')
    .where('l.id', id).first();
  if (!listing) return null;
  listing.images = (await db('listing_images').where({ listing_id: id }).orderBy('sort')).map((i) => `${UPLOAD_URL}/${i.file}`);
  return listing;
}

function canView(listing, user) {
  if (PUBLIC.includes(listing.status)) return true;
  return Boolean(user && (user.id === listing.seller_id || user.role === 'admin'));
}

// Atomarer Statuswechsel: schlägt fehl, wenn sich der Status inzwischen geändert hat.
async function transition(trx, id, from, changes) {
  const n = await trx('listings').where({ id }).whereIn('status', [].concat(from)).update({ ...changes, updated_at: trx.fn.now() });
  if (!n) throw new Error('Dieses Angebot wurde inzwischen geändert. Bitte die Seite neu laden.');
}

/* ---------- Verhandlung Verkäufer ↔ Shop ---------- */

async function shopBuy(id) {
  await db.transaction(async (trx) => {
    const l = await trx('listings').where({ id }).first();
    await transition(trx, id, OPEN_FOR_SHOP, { status: 'angekauft', final_price: l.asking_price });
    await trx('listing_messages').insert({ listing_id: id, author: 'shop', price: l.asking_price, message: 'Wir kaufen dein Spiel zum Wunschpreis an.' });
  });
}

async function shopCounter(id, amount, message) {
  const p = price(amount, 'Gegenangebot');
  await db.transaction(async (trx) => {
    await transition(trx, id, OPEN_FOR_SHOP, { status: 'gegenangebot', shop_offer: p });
    await trx('listing_messages').insert({ listing_id: id, author: 'shop', price: p, message: String(message || '').trim() || null });
  });
}

async function shopRelease(id, message) {
  await db.transaction(async (trx) => {
    await transition(trx, id, OPEN_FOR_SHOP, { status: 'marktplatz', shop_offer: null });
    await trx('listing_messages').insert({ listing_id: id, author: 'shop',
      message: String(message || '').trim() || 'Wir kaufen nicht selbst an, dein Spiel ist jetzt auf dem Marktplatz für andere Kunden freigegeben.' });
  });
}

async function shopReject(id, message) {
  await db.transaction(async (trx) => {
    await transition(trx, id, OPEN_FOR_SHOP, { status: 'abgelehnt' });
    await trx('listing_messages').insert({ listing_id: id, author: 'shop', message: String(message || '').trim() || 'Angebot abgelehnt.' });
  });
}

async function sellerAcceptOffer(id, sellerId) {
  await db.transaction(async (trx) => {
    const l = await trx('listings').where({ id, seller_id: sellerId }).first();
    if (!l || !l.shop_offer) throw new Error('Kein Gegenangebot vorhanden.');
    await transition(trx, id, 'gegenangebot', { status: 'angekauft', final_price: l.shop_offer });
    await trx('listing_messages').insert({ listing_id: id, author: 'verkaeufer', price: l.shop_offer, message: 'Gegenangebot angenommen.' });
  });
}

// Antwort des Verkäufers, optional mit neuem Wunschpreis → zurück an den Shop
async function sellerReply(id, sellerId, amount, message) {
  const p = amount ? price(amount, 'Neuer Wunschpreis') : null;
  const text = String(message || '').trim();
  if (!p && !text) throw new Error('Bitte einen neuen Preis oder eine Nachricht angeben.');
  await db.transaction(async (trx) => {
    const l = await trx('listings').where({ id, seller_id: sellerId }).first();
    if (!l) throw new Error('Angebot nicht gefunden.');
    await transition(trx, id, OPEN_FOR_SHOP, { status: 'angeboten', ...(p ? { asking_price: p } : {}) });
    await trx('listing_messages').insert({ listing_id: id, author: 'verkaeufer', price: p, message: text || null });
  });
}

async function withdraw(id, sellerId) {
  await db.transaction(async (trx) => {
    const l = await trx('listings').where({ id, seller_id: sellerId }).first();
    if (!l) throw new Error('Angebot nicht gefunden.');
    await transition(trx, id, [...OPEN_FOR_SHOP, 'marktplatz'], { status: 'zurueckgezogen' });
    await trx('listing_bids').where({ listing_id: id, status: 'offen' }).update({ status: 'abgelehnt' });
  });
}

/* ---------- Marktplatz ---------- */

async function buyNow(id, buyer) {
  await db.transaction(async (trx) => {
    const l = await trx('listings').where({ id }).first();
    if (!l) throw new Error('Angebot nicht gefunden.');
    if (l.seller_id === buyer.id) throw new Error('Du kannst dein eigenes Spiel nicht kaufen.');
    await transition(trx, id, 'marktplatz', { status: 'verkauft', buyer_id: buyer.id, final_price: l.asking_price });
    await trx('listing_bids').where({ listing_id: id, status: 'offen' }).update({ status: 'abgelehnt' });
  });
}

async function bid(id, bidder, amount, message) {
  const p = price(amount, 'Preisvorschlag');
  const l = await db('listings').where({ id }).first();
  if (!l || l.status !== 'marktplatz') throw new Error('Auf dieses Angebot kann nicht (mehr) geboten werden.');
  if (l.seller_id === bidder.id) throw new Error('Du kannst nicht auf dein eigenes Spiel bieten.');
  if (p >= Number(l.asking_price)) throw new Error('Dein Vorschlag liegt beim Wunschpreis oder darüber – kauf das Spiel dann direkt.');
  const text = String(message || '').trim();
  if (text.length > 500) throw new Error('Die Nachricht darf höchstens 500 Zeichen lang sein.');
  // Ein offener Vorschlag pro Kunde: ein neuer ersetzt den alten
  await db('listing_bids').where({ listing_id: id, user_id: bidder.id, status: 'offen' }).update({ status: 'abgelehnt' });
  await db('listing_bids').insert({ listing_id: id, user_id: bidder.id, amount: p, message: text || null });
}

async function acceptBid(id, sellerId, bidId) {
  await db.transaction(async (trx) => {
    const l = await trx('listings').where({ id, seller_id: sellerId }).first();
    const b = await trx('listing_bids').where({ id: bidId, listing_id: id, status: 'offen' }).first();
    if (!l || !b) throw new Error('Preisvorschlag nicht gefunden.');
    await transition(trx, id, 'marktplatz', { status: 'verkauft', buyer_id: b.user_id, final_price: b.amount });
    await trx('listing_bids').where({ id: b.id }).update({ status: 'angenommen' });
    await trx('listing_bids').where({ listing_id: id, status: 'offen' }).update({ status: 'abgelehnt' });
  });
}

async function rejectBid(id, sellerId, bidId) {
  const l = await db('listings').where({ id, seller_id: sellerId }).first();
  if (!l) throw new Error('Angebot nicht gefunden.');
  await db('listing_bids').where({ id: bidId, listing_id: id, status: 'offen' }).update({ status: 'abgelehnt' });
}

async function messages(id) {
  return db('listing_messages').where({ listing_id: id }).orderBy('id');
}

async function bids(id) {
  return db('listing_bids as b').join('users as u', 'u.id', 'b.user_id')
    .select('b.*', 'u.name as bidder').where('b.listing_id', id).orderBy([{ column: 'b.status', order: 'desc' }, { column: 'b.amount', order: 'desc' }]);
}

async function cover(ids) {
  if (!ids.length) return {};
  const rows = await db('listing_images').whereIn('listing_id', ids).orderBy('sort');
  const map = {};
  rows.forEach((r) => { if (!map[r.listing_id]) map[r.listing_id] = `${UPLOAD_URL}/${r.file}`; });
  return map;
}

async function withCovers(list) {
  const covers = await cover(list.map((l) => l.id));
  return list.map((l) => ({ ...l, cover: covers[l.id] || null }));
}

function baseList() {
  return db('listings as l').leftJoin('categories as c', 'c.id', 'l.category_id').join('users as u', 'u.id', 'l.seller_id')
    .select('l.*', 'c.name as platform', 'u.name as seller_name');
}

module.exports = {
  UPLOAD_DIR, UPLOAD_URL, STATUS_LABELS, CONDITIONS, CONDITIONS_BY_TYPE, PUBLIC, OPEN_FOR_SHOP, imageType,
  create, get, canView, shopBuy, shopCounter, shopRelease, shopReject, sellerAcceptOffer, sellerReply, withdraw,
  buyNow, bid, acceptBid, rejectBid, messages, bids, withCovers, baseList,
};
