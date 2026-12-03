// Unit-Tests für die Fachlogik. Ausführen mit: npm test
// Nutzt eine In-Memory-Datenbank, die echte data/shop.db bleibt unberührt.
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const pricing = require('../src/domain/pricing');
const { evaluate } = require('../src/domain/marketAccess');
const { scoreProduct } = require('../src/domain/matching');
const { luhnValid } = require('../src/domain/payments');
const edi = require('../src/domain/edi');
const { parseMoney } = require('../src/utils/format');

test('Staffelpreise und verhandelte Preise', () => {
  const product = { price_cents: 1000 };
  const tiers = [{ min_qty: 10, price_cents: 900 }, { min_qty: 50, price_cents: 800 }];
  assert.deepEqual(pricing.unitPrice(product, 1, tiers), { cents: 1000, source: 'base' });
  assert.deepEqual(pricing.unitPrice(product, 10, tiers), { cents: 900, source: 'tier' });
  assert.deepEqual(pricing.unitPrice(product, 60, tiers), { cents: 800, source: 'tier' });
  assert.deepEqual(pricing.unitPrice(product, 60, tiers, { status: 'accepted', agreed_price_cents: 700 }), { cents: 700, source: 'negotiation' });
});

test('Versandkosten nur für versandpflichtige Güter (Objekt-Klassifizierung)', () => {
  const opts = { taxRate: 19, shippingFlatCents: 495, freeShippingThresholdCents: 5000 };
  assert.equal(pricing.totals([{ object_type: 'digital', line_cents: 1000 }], opts).shipping, 0);
  assert.equal(pricing.totals([{ object_type: 'physical', line_cents: 1000 }], opts).shipping, 495);
  assert.equal(pricing.totals([{ object_type: 'semi_digital', line_cents: 6000 }], opts).shipping, 0); // versandkostenfrei
  assert.equal(pricing.totals([{ object_type: 'digital', line_cents: 11900 }], opts).tax, 1900);
});

test('Markt-Zutrittsregelung', () => {
  const approved = { status: 'approved' };
  const pending = { status: 'pending' };
  assert.equal(evaluate('open', null).canBuy, true);
  assert.equal(evaluate('restricted', null).canBrowse, true);
  assert.equal(evaluate('restricted', null).canSeePrices, false);
  assert.equal(evaluate('restricted', pending).canBuy, false);
  assert.equal(evaluate('restricted', approved).canBuy, true);
  assert.equal(evaluate('closed', null).canBrowse, false);
  assert.equal(evaluate('closed', approved).canBrowse, true);
});

test('Präferenz-Matching', () => {
  const p = { name: 'Monitor 27', description: 'USB-C', specifications: '{}', category_id: 1, object_type: 'physical', price_cents: 20000, delivery_days: 3, quality: 'Premium' };
  assert.equal(scoreProduct(p, { keywords: 'monitor', category_id: 1, max_price_cents: 25000 }).score, 100);
  assert.ok(scoreProduct(p, { keywords: 'drucker', category_id: 2 }).score === 0);
  assert.ok(scoreProduct(p, { keywords: 'monitor', max_price_cents: 10000 }).score < 100);
});

test('Zahlung: Luhn-Prüfung', () => {
  assert.equal(luhnValid('4242424242424242'), true);
  assert.equal(luhnValid('4242424242424241'), false);
});

test('EDIFACT: Maskierung und Segmentzählung', () => {
  assert.equal(edi.esc("O'Reilly + Co: 50?"), "O?'Reilly ?+ Co?: 50??");
  const order = {
    id: 1, order_number: 'ES-2026-00001', created_at: '2026-10-22 10:00:00', company: null, first_name: 'Erika', last_name: 'Muster',
    street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', country: 'DE', total_cents: 5990,
    items: [{ sku: 'A', name: 'Monitor', quantity: 2, unit_price_cents: 2000, object_type: 'physical' }, { sku: 'B', name: 'E-Book', quantity: 1, unit_price_cents: 1990, object_type: 'digital' }],
  };
  const msg = edi.orderToEdifact(order, { senderId: '1', receiverId: '2' });
  const segments = msg.trim().split('\n');
  const unh = segments.findIndex((s) => s.startsWith('UNH'));
  const unt = segments.findIndex((s) => s.startsWith('UNT'));
  assert.match(segments[unt], new RegExp(`^UNT\\+${unt - unh + 1}\\+1'$`));
  assert.ok(msg.includes('LIN+1++A:SA'));
  assert.ok(!msg.includes('E-Book'), 'digitale Positionen gehen nicht an die Logistik');
});

test('Geldbeträge parsen', () => {
  assert.equal(parseMoney('12,90'), 1290);
  assert.equal(parseMoney('1.299,00'), 129900);
  assert.equal(parseMoney('12.5'), 1250);
  assert.equal(parseMoney(''), null);
});
