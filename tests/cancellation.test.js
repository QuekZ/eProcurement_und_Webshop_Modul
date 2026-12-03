// Tests für die Stornierung einzelner Bestellpositionen (orders.cancelItem).
// Nutzt eine In-Memory-Datenbank, die echte data/shop.db bleibt unberührt.
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const { one } = require('../src/db/database');
const products = require('../src/domain/products');
const cart = require('../src/domain/cart');
const orders = require('../src/domain/orders');
const { evaluate } = require('../src/domain/marketAccess');

const base = { specifications: '{}', delivery_days: 2, active: true, min_order_qty: 1 };
const physicalId = products.save(null, { ...base, sku: 'P-1', name: 'Stuhl', object_type: 'physical', price_cents: 1000, stock: 10 });
const digitalId = products.save(null, { ...base, sku: 'D-1', name: 'E-Book', object_type: 'digital', price_cents: 500, stock: 0 });
const stock = () => one('SELECT stock FROM products WHERE id = ?', physicalId).stock;

function placeOrder(lines, cardNumber = '4242424242424242') {
  const session = { cart: [] };
  for (const [id, qty] of lines) cart.add(session, id, qty);
  return orders.place({
    cart: cart.build(session, null),
    customer: null,
    access: evaluate('open', null),
    form: { email: 'test@example.com', first_name: 'T', last_name: 'Est', street: 'Weg 1', zip: '12345', city: 'Ort', country: 'DE',
      payment_method: 'demo_card', card_number: cardNumber, accept_terms: '1', waive_withdrawal: '1' },
  }).order;
}

test('Teilstornierung: Lager, Summe und Erstattung', () => {
  const order = placeOrder([[physicalId, 3], [digitalId, 1]]);
  assert.equal(order.total_cents, 3000 + 500 + 495); // inkl. Versand
  assert.equal(stock(), 7);
  const item = order.items.find((i) => i.object_type === 'physical');

  const after = orders.cancelItem(order.id, item.id, 1, { by: 'customer' });
  assert.equal(stock(), 8);
  assert.equal(after.items.find((i) => i.id === item.id).open_qty, 2);
  assert.equal(after.total_cents, 2000 + 500 + 495);
  assert.equal(after.refunded_cents, 1000);
  assert.equal(after.status, 'confirmed');

  // Rest stornieren: Versand entfällt, Bestellung bleibt wegen des E-Books bestehen
  const rest = orders.cancelItem(order.id, item.id, 0, { by: 'customer' });
  assert.equal(stock(), 10);
  assert.equal(rest.shipping_cents, 0);
  assert.equal(rest.total_cents, 500);
  assert.equal(rest.refunded_cents, 3495);
  assert.equal(rest.status, 'confirmed');
});

test('Digitale Produkte sind nicht stornierbar', () => {
  const order = placeOrder([[digitalId, 1]]);
  assert.throws(() => orders.cancelItem(order.id, order.items[0].id, 1, { by: 'admin' }), /Nur physische Produkte/);
});

test('Kunde nur vor Übergabe an die Logistik, Admin auch danach', () => {
  const order = placeOrder([[physicalId, 2]]);
  orders.updateStatus(order.id, { status: 'processing' }, 'Test');
  const itemId = order.items[0].id;
  assert.throws(() => orders.cancelItem(order.id, itemId, 1, { by: 'customer' }), /Versand übergeben/);
  orders.cancelItem(order.id, itemId, 1, { by: 'admin' });
  assert.throws(() => orders.cancelItem(order.id, itemId, 5, { by: 'admin' }), /zwischen 1 und 1/);
});

test('Alles storniert -> Bestellung storniert und erstattet; keine doppelte Lagerrückbuchung', () => {
  const before = stock();
  const order = placeOrder([[physicalId, 2]]);
  const done = orders.cancelItem(order.id, order.items[0].id, 0, { by: 'customer' });
  assert.equal(done.status, 'cancelled');
  assert.equal(done.payment_status, 'refunded');
  assert.equal(stock(), before);

  // Teilstorno + anschließende Gesamtstornierung bucht nur die Restmenge zurück
  const order2 = placeOrder([[physicalId, 3]]);
  orders.cancelItem(order2.id, order2.items[0].id, 1, { by: 'admin' });
  orders.updateStatus(order2.id, { status: 'cancelled' }, 'Test');
  assert.equal(stock(), before);
});
