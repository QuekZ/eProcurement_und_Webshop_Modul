// Bestellabwicklung inkl. Objekt-Klassifizierung (digital, semi-digital, physisch)
// und Logistik-Anbindung (EDIFACT DESADV / INVOIC).
const crypto = require('crypto');
const { db } = require('../db/db');
const payment = require('./payment');
const edifact = require('./edifact');
const { canAccess } = require('./access');

const FREE_SHIPPING_FROM = 100;
const SHIPPING_FLAT = 5;
const CARRIERS = ['DHL', 'DPD', 'UPS'];

function needsShipping(objectType) {
  return objectType !== 'digital';
}

// Versand nur für Boxen: pauschal 5 €, ab 100 € Warenwert der Boxen versandkostenfrei.
function shippingCost(items) {
  const shippable = items.filter((i) => needsShipping(i.object_type));
  if (!shippable.length) return 0;
  const subtotal = shippable.reduce((s, i) => s + i.unit_price * i.quantity, 0);
  return subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING_FLAT;
}

// Nur die Box mit CD kann zurückgegeben werden; Codes (digital und in der Box) nicht.
function refundable(objectType) {
  return objectType === 'physical';
}

function licenseKey() {
  return crypto.randomBytes(10).toString('hex').toUpperCase().match(/.{1,5}/g).join('-');
}

function orderNo() {
  return `B${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
}

// Gültiger Rabattcode (aktiv, Nutzungslimit nicht erreicht) oder null.
async function findDiscount(code, trx = db) {
  if (!code) return null;
  const row = await trx('discount_codes').where({ code: String(code).trim().toUpperCase(), active: true }).first();
  if (!row || (row.max_uses !== null && row.uses >= row.max_uses)) return null;
  return row;
}

function discountAmount(subtotal, discountRow) {
  return discountRow ? Math.round(subtotal * discountRow.percent) / 100 : 0;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// items: [{ product, quantity, unit_price }]
// user ist null bei Gastbestellungen; dann sind guest.name und guest.email Pflicht.
async function createOrder({
  user, guest = null, items, paymentMethod, paymentData, address, billingAddress = null, discountCode = null, digitalConsent = false,
  channel = 'webshop', contractId = null,
}) {
  if (!items.length) throw new Error('Der Warenkorb ist leer.');
  const lines = items.map((i) => ({ ...i.product, quantity: i.quantity, unit_price: Number(i.unit_price ?? i.product.price) }));
  const anyShipping = lines.some((l) => needsShipping(l.object_type));
  if (anyShipping && !address) throw new Error('Für physische Güter wird eine Lieferadresse benötigt.');
  // § 356 Abs. 5 BGB: Bei digitalen Inhalten erlischt das Widerrufsrecht nur mit ausdrücklicher Zustimmung.
  if (channel === 'webshop' && lines.some((l) => l.object_type === 'digital') && !digitalConsent) {
    throw new Error('Bitte bestätigen Sie, dass Sie bei Game-Codes auf Ihr Widerrufsrecht verzichten.');
  }

  const email = user ? user.email : String(guest?.email || '').trim();
  const name = user ? user.name : String(guest?.name || '').trim();
  if (!user && (!name || !EMAIL.test(email))) throw new Error('Bitte Name und eine gültige E-Mail-Adresse angeben – dorthin senden wir Ihren Game-Code.');
  // Bei reinen Code-Bestellungen ersetzt die Rechnungsadresse die Lieferadresse.
  const billing = String(billingAddress || '').trim() || (anyShipping ? address : user?.address) || '';
  if (channel === 'webshop' && !billing) throw new Error('Bitte geben Sie eine Rechnungsadresse an.');

  const method = payment.METHODS[paymentMethod];
  if (!method || !canAccess(user, method.minLevel)) throw new Error('Diese Zahlungsart steht Ihnen nicht zur Verfügung.');

  const subtotal = Math.round(lines.reduce((s, l) => s + l.unit_price * l.quantity, 0) * 100) / 100;
  const shipping = shippingCost(lines);
  const discountRow = await findDiscount(discountCode);
  if (discountCode && !discountRow) throw new Error('Der Rabattcode ist ungültig oder abgelaufen.');
  const discount = discountAmount(subtotal, discountRow);
  const result = payment.process(paymentMethod, paymentData);
  if (result.status === 'fehlgeschlagen') throw new Error(result.error);

  const orderId = await db.transaction(async (trx) => {
    if (discountRow) await trx('discount_codes').where({ code: discountRow.code }).increment('uses', 1);
    for (const l of lines) {
      const current = await trx('products').where({ id: l.id }).first();
      if (needsShipping(current.object_type) && current.stock < l.quantity) {
        throw new Error(`Nicht genügend Bestand für ${current.name} (verfügbar: ${current.stock}).`);
      }
      if (needsShipping(current.object_type)) await trx('products').where({ id: l.id }).decrement('stock', l.quantity);
    }
    const [row] = await trx('orders').insert({
      order_no: orderNo(),
      user_id: user ? user.id : null,
      email,
      customer_name: name,
      channel,
      payment_method: paymentMethod,
      payment_status: result.status,
      payment_ref: result.ref,
      subtotal,
      discount,
      discount_code: discountRow ? discountRow.code : null,
      shipping_cost: shipping,
      total: Math.round((subtotal - discount + shipping) * 100) / 100,
      shipping_address: anyShipping ? address : null,
      billing_address: billing || null,
      contract_id: contractId,
    }).returning('id');
    const id = typeof row === 'object' ? row.id : row;
    await trx('order_items').insert(lines.map((l) => ({
      order_id: id, product_id: l.id, sku: l.sku, name: l.name, object_type: l.object_type, quantity: l.quantity, unit_price: l.unit_price,
    })));
    if (contractId) await trx('contracts').where({ id: contractId }).update({ status: 'abgerufen', order_id: id });
    return id;
  });

  if (result.status === 'bezahlt' || result.release) await release(orderId, result.status === 'bezahlt');
  return getOrder(orderId);
}

// Freigabe nach Zahlungseingang: Code für Game-Codes (bei der Box liegt er im Paket), Kommissionierung für den Rest.
async function release(orderId, paid = true) {
  const order = await db('orders').where({ id: orderId }).first();
  const items = await db('order_items').where({ order_id: orderId });
  for (const it of items) {
    if (it.object_type === 'digital' && !it.license_key) {
      await db('order_items').where({ id: it.id }).update({ license_key: licenseKey() });
    }
  }
  const status = items.some((i) => needsShipping(i.object_type)) ? 'in_kommissionierung' : 'abgeschlossen';
  await db('orders').where({ id: orderId }).update({ status, ...(paid ? { payment_status: 'bezahlt' } : {}) });

  const fresh = await db('orders').where({ id: orderId }).first();
  await edifact.log('out', 'EDIFACT', 'INVOIC', fresh.order_no, edifact.buildInvoic(fresh, items, await customerOf(order)));
}

// Kundenangaben einer Bestellung – Konto oder, bei Gästen, die Angaben aus der Bestellung.
async function customerOf(order) {
  const user = order.user_id ? await db('users').where({ id: order.user_id }).first() : null;
  return user || { name: order.customer_name || 'Gast', email: order.email, company: null };
}

async function markPaid(orderId) {
  const order = await db('orders').where({ id: orderId }).first();
  if (order.status === 'neu') return release(orderId, true);
  await db('orders').where({ id: orderId }).update({ payment_status: 'bezahlt' });
}

// Versand an den Logistikdienstleister melden (DESADV).
async function ship(orderId) {
  const order = await db('orders').where({ id: orderId }).first();
  const carrier = CARRIERS[order.id % CARRIERS.length];
  const tracking = `${carrier}${Date.now().toString().slice(-10)}`;
  await db('orders').where({ id: orderId }).update({ status: 'versandt', carrier, tracking_no: tracking });
  const fresh = await db('orders').where({ id: orderId }).first();
  const items = await db('order_items').where({ order_id: orderId });
  await edifact.log('out', 'EDIFACT', 'DESADV', order.order_no, edifact.buildDesadv(fresh, items, await customerOf(order)));
}

async function deliver(orderId) {
  const order = await db('orders').where({ id: orderId }).first();
  await db('orders').where({ id: orderId }).update({ status: 'zugestellt' });
  if (order.contract_id) await db('contracts').where({ id: order.contract_id }).update({ status: 'erfuellt' });
}

// Rückerstattung nur, wenn jede Position eine Box mit CD ist; der Bestand wird zurückgebucht.
async function refund(orderId) {
  const order = await getOrder(orderId);
  if (!order.items.every((i) => refundable(i.object_type))) {
    throw new Error('Game-Codes und Boxen mit Game-Code sind von der Rückerstattung ausgeschlossen.');
  }
  if (order.status === 'storniert') throw new Error('Diese Bestellung wurde bereits erstattet.');
  await db.transaction(async (trx) => {
    for (const i of order.items) await trx('products').where({ id: i.product_id }).increment('stock', i.quantity);
    await trx('orders').where({ id: orderId }).update({ status: 'storniert' });
  });
}

async function getOrder(id) {
  const order = await db('orders').where({ id }).first();
  if (!order) return null;
  order.items = await db('order_items').where({ order_id: id });
  return order;
}

module.exports = { FREE_SHIPPING_FROM, needsShipping, refundable, refund, findDiscount, discountAmount, customerOf, shippingCost, createOrder, release, markPaid, ship, deliver, getOrder };
