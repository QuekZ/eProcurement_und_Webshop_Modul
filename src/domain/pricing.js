// Preisberechnung (Hard-Facts eines Vertrags: Preis, Menge, Versand, Steuer).
// Reine Funktionen ohne Datenbankzugriff -> leicht testbar (tests/pricing.test.js).
const { getType } = require('./objectTypes');

// Stückpreis für eine Menge. Reihenfolge:
// 1. ausgehandelter Preis (angenommene Verhandlung)
// 2. Staffelpreis (höchste Staffel, deren Mindestmenge erreicht ist)
// 3. Grundpreis
function unitPrice(product, quantity, tiers = [], negotiation = null) {
  if (negotiation && negotiation.status === 'accepted' && negotiation.agreed_price_cents != null) {
    return { cents: negotiation.agreed_price_cents, source: 'negotiation' };
  }
  let result = { cents: product.price_cents, source: 'base' };
  for (const tier of [...tiers].sort((a, b) => a.min_qty - b.min_qty)) {
    if (quantity >= tier.min_qty) result = { cents: tier.price_cents, source: 'tier' };
  }
  return result;
}

// Enthaltene MwSt. aus einem Bruttobetrag
const includedTax = (grossCents, ratePercent) => Math.round(grossCents - grossCents / (1 + ratePercent / 100));

// lines: [{ object_type, line_cents }]
// opts:  { taxRate, shippingFlatCents, freeShippingThresholdCents }
function totals(lines, opts) {
  const subtotal = lines.reduce((sum, l) => sum + l.line_cents, 0);
  const needsShipping = lines.some((l) => getType(l.object_type).requiresShipping);
  const freeShipping = opts.freeShippingThresholdCents > 0 && subtotal >= opts.freeShippingThresholdCents;
  const shipping = needsShipping && !freeShipping ? opts.shippingFlatCents : 0;
  const total = subtotal + shipping;
  return { subtotal, shipping, total, tax: includedTax(total, opts.taxRate), needsShipping, taxRate: opts.taxRate };
}

const PRICE_SOURCES = { base: 'Listenpreis', tier: 'Staffelpreis', negotiation: 'Verhandelter Preis' };

module.exports = { unitPrice, includedTax, totals, PRICE_SOURCES };
