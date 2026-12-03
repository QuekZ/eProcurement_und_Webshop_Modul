// ANFORDERUNG: Verhandlungs- & Abschlusslogik -> "rechtssichere Vertragsaushandlung (Hard-Facts)"
// ANFORDERUNG: Informationsklasse "Transaktionsstatus" -> Verhandlungsstatus
//
// Ablauf (Zustandsautomat):
//   Kunde schlägt Preis vor           -> open
//   Admin nimmt an                    -> accepted (agreed = Vorschlag)
//   Admin macht Gegenangebot          -> countered
//     Kunde nimmt Gegenangebot an     -> accepted (agreed = Gegenangebot)
//     Kunde lehnt ab                  -> rejected
//   Admin lehnt ab                    -> rejected
//   accepted + bestellt               -> ordered
//   accepted + Frist abgelaufen       -> expired
const { one, all, insert, update, run } = require('../db/database');
const settings = require('./settings');
const { nowSql } = require('../utils/format');

const STATUS = {
  open: 'Offen – wartet auf Anbieter',
  countered: 'Gegenangebot erhalten',
  accepted: 'Angenommen – kann bestellt werden',
  rejected: 'Abgelehnt',
  ordered: 'Bestellt',
  expired: 'Abgelaufen',
};

const SELECT = `
  SELECT n.*, p.name AS product_name, p.slug AS product_slug, p.sku, p.price_cents AS list_price_cents,
         c.first_name || ' ' || c.last_name AS customer_name, c.company AS customer_company, c.email AS customer_email
  FROM negotiations n
  JOIN products p ON p.id = n.product_id
  JOIN customers c ON c.id = n.customer_id`;

// Abgelaufene Angebote lazy beim Lesen markieren
function expireOld() {
  run("UPDATE negotiations SET status = 'expired', updated_at = ? WHERE status = 'accepted' AND valid_until < ?", nowSql(), nowSql());
}

function validUntil() {
  const d = new Date(Date.now() + settings.getInt('negotiation_valid_days') * 86400000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function create({ customerId, product, quantity, proposedCents, message }) {
  if (!product.negotiable) throw new Error('Für dieses Produkt ist keine Preisverhandlung möglich.');
  if (quantity < product.min_order_qty) throw new Error(`Mindestmenge: ${product.min_order_qty}`);
  if (!(proposedCents > 0)) throw new Error('Bitte einen gültigen Preisvorschlag angeben.');
  return insert('negotiations', {
    customer_id: customerId, product_id: product.id, quantity,
    proposed_price_cents: proposedCents, customer_message: message || null,
  });
}

function get(id) { expireOld(); return one(`${SELECT} WHERE n.id = ?`, id); }
function listForCustomer(customerId) { expireOld(); return all(`${SELECT} WHERE n.customer_id = ? ORDER BY n.updated_at DESC`, customerId); }
function listAll(status) {
  expireOld();
  return status ? all(`${SELECT} WHERE n.status = ? ORDER BY n.updated_at DESC`, status) : all(`${SELECT} ORDER BY n.updated_at DESC`);
}

function assertStatus(n, ...allowed) {
  if (!n || !allowed.includes(n.status)) throw new Error('Diese Aktion ist im aktuellen Verhandlungsstatus nicht möglich.');
}

// --- Aktionen des Anbieters (Admin) ---
function adminAccept(id, message) {
  const n = get(id); assertStatus(n, 'open');
  update('negotiations', id, { status: 'accepted', agreed_price_cents: n.proposed_price_cents, admin_message: message || null, valid_until: validUntil(), updated_at: nowSql() });
}
function adminCounter(id, counterCents, message) {
  const n = get(id); assertStatus(n, 'open');
  if (!(counterCents > 0)) throw new Error('Bitte einen gültigen Gegenpreis angeben.');
  update('negotiations', id, { status: 'countered', counter_price_cents: counterCents, admin_message: message || null, updated_at: nowSql() });
}
function adminReject(id, message) {
  const n = get(id); assertStatus(n, 'open', 'countered');
  update('negotiations', id, { status: 'rejected', admin_message: message || null, updated_at: nowSql() });
}

// --- Aktionen des Kunden ---
function customerAccept(id, customerId) {
  const n = get(id); assertStatus(n, 'countered');
  if (n.customer_id !== customerId) throw new Error('Keine Berechtigung.');
  update('negotiations', id, { status: 'accepted', agreed_price_cents: n.counter_price_cents, valid_until: validUntil(), updated_at: nowSql() });
}
function customerReject(id, customerId) {
  const n = get(id); assertStatus(n, 'countered', 'open');
  if (n.customer_id !== customerId) throw new Error('Keine Berechtigung.');
  update('negotiations', id, { status: 'rejected', updated_at: nowSql() });
}

const markOrdered = (id) => update('negotiations', id, { status: 'ordered', updated_at: nowSql() });

module.exports = {
  STATUS, create, get, listForCustomer, listAll,
  adminAccept, adminCounter, adminReject, customerAccept, customerReject, markOrdered,
};
