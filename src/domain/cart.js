// Warenkorb. Gespeichert wird in der Session nur [{ productId, qty, negotiationId }].
// Preise, Bestände und Verhandlungen werden bei jedem Aufruf frisch aus der DB berechnet,
// damit der Kunde nie mit veralteten Preisen bestellt.
const products = require('./products');
const negotiations = require('./negotiations');
const settings = require('./settings');
const pricing = require('./pricing');
const { getType } = require('./objectTypes');

const items = (session) => (session.cart ||= []);

function add(session, productId, qty, negotiationId = null) {
  const cart = items(session);
  const existing = !negotiationId && cart.find((l) => l.productId === productId && !l.negotiationId);
  if (existing) existing.qty += qty;
  else if (!cart.some((l) => negotiationId && l.negotiationId === negotiationId)) cart.push({ productId, qty, negotiationId });
}

function setQty(session, index, qty) {
  const line = items(session)[index];
  if (!line) return;
  if (qty <= 0) items(session).splice(index, 1);
  else if (!line.negotiationId) line.qty = qty; // verhandelte Menge ist fix
}

const remove = (session, index) => items(session).splice(index, 1);
const clear = (session) => { session.cart = []; };
const count = (session) => items(session).reduce((n, l) => n + l.qty, 0);

// Baut den vollständigen Warenkorb inkl. Preisen, Summen und Problemen.
function build(session, customer) {
  const lines = [];
  const errors = [];
  items(session).forEach((entry, index) => {
    const product = products.getById(entry.productId);
    if (!product || !product.active) {
      errors.push('Ein Artikel ist nicht mehr verfügbar und wurde entfernt.');
      entry.remove = true;
      return;
    }
    let negotiation = null;
    if (entry.negotiationId) {
      negotiation = negotiations.get(entry.negotiationId);
      if (!negotiation || !customer || negotiation.customer_id !== customer.id || negotiation.status !== 'accepted') {
        errors.push(`Das verhandelte Angebot für „${product.name}“ ist nicht mehr gültig und wurde entfernt.`);
        entry.remove = true;
        return;
      }
    }
    const type = getType(product.object_type);
    const price = pricing.unitPrice(product, entry.qty, products.getTiers(product.id), negotiation);
    const problems = [];
    if (type.tracksStock && entry.qty > product.stock) problems.push(`Nur noch ${product.stock} auf Lager.`);
    if (entry.qty < product.min_order_qty) problems.push(`Mindestbestellmenge: ${product.min_order_qty}.`);
    lines.push({
      index, product, type, negotiation,
      qty: entry.qty,
      object_type: product.object_type,
      unit_cents: price.cents,
      price_source: price.source,
      line_cents: price.cents * entry.qty,
      problems,
    });
  });
  session.cart = items(session).filter((e) => !e.remove);
  // Indizes nach dem Entfernen neu vergeben
  lines.forEach((l, i) => { l.index = i; });

  const totals = pricing.totals(lines, {
    taxRate: settings.getNumber('tax_rate'),
    shippingFlatCents: settings.getInt('shipping_flat_cents'),
    freeShippingThresholdCents: settings.getInt('free_shipping_threshold_cents'),
  });
  return {
    lines, totals, errors,
    isEmpty: lines.length === 0,
    hasProblems: lines.some((l) => l.problems.length),
    needsWithdrawalWaiver: lines.some((l) => l.type.withdrawalWaiverRequired),
  };
}

module.exports = { add, setQty, remove, clear, count, build };
