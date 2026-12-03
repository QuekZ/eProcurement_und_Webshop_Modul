// Bestellungen = Vertragsabschluss + Abwicklung.
// ANFORDERUNG: Verhandlungs- & Abschlusslogik -> rechtssicherer Abschluss (AGB-Version, Zeitstempel,
//              Vertrags-Snapshot mit allen Hard-Facts, Verzicht auf Widerruf bei digitalen Inhalten)
// ANFORDERUNG: Informationsklasse "Transaktionsstatus" -> Kontraktüberwachung (order_events), Lieferstatus
const crypto = require('node:crypto');
const { one, all, run, insert, update, transaction } = require('../db/database');
const settings = require('./settings');
const negotiations = require('./negotiations');
const { PROVIDERS } = require('./payments');
const { getType } = require('./objectTypes');
const { includedTax } = require('./pricing');
const { randomToken, nowSql, formatMoney } = require('../utils/format');

// Lieferstatus / Auftragsstatus
const STATUS = {
  received: 'Eingegangen',
  confirmed: 'Bestätigt',
  processing: 'In Bearbeitung (an Logistik übergeben)',
  shipped: 'Versendet',
  delivered: 'Zugestellt',
  cancelled: 'Storniert',
};

const licenseKey = () => crypto.randomBytes(8).toString('hex').toUpperCase().match(/.{4}/g).join('-');

function logEvent(orderId, type, message, actor = 'System') {
  insert('order_events', { order_id: orderId, type, message, actor });
}

// Prüft den Bestellwunsch, legt Bestellung + Positionen an und führt die Zahlung aus.
// form: Adressdaten, payment_method, accept_terms, waive_withdrawal, card_number, notes
function place({ cart, customer, form, access }) {
  if (cart.isEmpty) throw new Error('Ihr Warenkorb ist leer.');
  if (cart.hasProblems) throw new Error('Bitte prüfen Sie die Hinweise im Warenkorb.');
  if (!access.canBuy) throw new Error('Für Bestellungen ist ein freigeschaltetes Kundenkonto erforderlich.');
  if (!customer && !access.guestCheckout) throw new Error('Bitte melden Sie sich an.');

  for (const field of ['email', 'first_name', 'last_name']) {
    if (!String(form[field] || '').trim()) throw new Error('Bitte füllen Sie alle Pflichtfelder aus.');
  }
  if (cart.totals.needsShipping) {
    for (const field of ['street', 'zip', 'city', 'country']) {
      if (!String(form[field] || '').trim()) throw new Error('Bitte geben Sie eine vollständige Lieferadresse an.');
    }
  }
  if (!form.accept_terms) throw new Error('Bitte akzeptieren Sie die AGB und nehmen Sie die Widerrufsbelehrung zur Kenntnis.');
  if (cart.needsWithdrawalWaiver && !form.waive_withdrawal) {
    throw new Error('Für digitale Inhalte ist Ihre Zustimmung zur sofortigen Ausführung erforderlich.');
  }

  const provider = PROVIDERS[form.payment_method];
  if (!provider || !settings.getList('payment_methods').includes(form.payment_method)) throw new Error('Bitte wählen Sie eine Zahlungsart.');
  const availability = provider.isAvailable({ customer });
  if (!availability.ok) throw new Error(availability.reason);

  const acceptedAt = nowSql();

  // Vertrags-Snapshot: alle Hard-Facts zum Zeitpunkt des Vertragsschlusses.
  // Wird unverändert gespeichert, auch wenn sich später Preise oder AGB ändern.
  const snapshot = {
    seller: { name: settings.get('shop_name'), imprint: settings.get('imprint_text') },
    buyer: { email: form.email, company: form.company || null, name: `${form.first_name} ${form.last_name}`, address: [form.street, `${form.zip || ''} ${form.city || ''}`.trim(), form.country].filter(Boolean).join(', ') },
    items: cart.lines.map((l) => ({
      sku: l.product.sku, name: l.product.name, object_type: l.object_type, quantity: l.qty,
      unit_price_cents: l.unit_cents, price_source: l.price_source, negotiation_id: l.negotiation?.id || null,
      delivery: l.type.requiresShipping ? `Versand, ca. ${l.product.delivery_days} Werktage` : 'Download nach Zahlungseingang',
    })),
    totals: cart.totals,
    currency: settings.get('currency'),
    payment_method: provider.label,
    terms_version: settings.get('terms_version'),
    terms_accepted_at: acceptedAt,
    withdrawal_waived_for_digital_content: Boolean(form.waive_withdrawal && cart.needsWithdrawalWaiver),
  };

  const order = transaction(() => {
    const orderId = insert('orders', {
      customer_id: customer?.id || null,
      email: form.email.trim(),
      company: form.company || null,
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      street: form.street || null, zip: form.zip || null, city: form.city || null, country: form.country || null,
      subtotal_cents: cart.totals.subtotal,
      shipping_cents: cart.totals.shipping,
      tax_cents: cart.totals.tax,
      total_cents: cart.totals.total,
      payment_method: form.payment_method,
      terms_version: snapshot.terms_version,
      terms_accepted_at: acceptedAt,
      withdrawal_waived: snapshot.withdrawal_waived_for_digital_content,
      contract_snapshot: JSON.stringify(snapshot),
      notes: form.notes || null,
    });
    const orderNumber = `ES-${new Date().getFullYear()}-${String(orderId).padStart(5, '0')}`;
    update('orders', orderId, { order_number: orderNumber });

    for (const line of cart.lines) {
      const type = line.type;
      insert('order_items', {
        order_id: orderId,
        product_id: line.product.id,
        sku: line.product.sku,
        name: line.product.name,
        object_type: line.object_type,
        quantity: line.qty,
        unit_price_cents: line.unit_cents,
        price_source: line.price_source,
        negotiation_id: line.negotiation?.id || null,
        license_key: type.generatesLicenseKey ? licenseKey() : null,
        download_token: type.deliversDownload && line.product.download_file ? randomToken() : null,
      });
      if (type.tracksStock) {
        const res = run('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?', line.qty, line.product.id, line.qty);
        if (res.changes === 0) throw new Error(`„${line.product.name}“ ist nicht mehr in ausreichender Menge verfügbar.`);
      }
      if (line.negotiation) negotiations.markOrdered(line.negotiation.id);
    }
    logEvent(orderId, 'created', `Bestellung eingegangen. AGB v${snapshot.terms_version} akzeptiert.`, form.email);
    return getById(orderId);
  });

  // Zahlung nach dem Anlegen ausführen (Bestellnummer wird als Referenz benötigt)
  const payment = provider.authorize(order, form);
  logEvent(order.id, 'payment', `${provider.label}: ${payment.message}`);
  if (payment.status === 'failed') {
    // Zahlung abgelehnt: Bestellung stornieren, Lager und Verhandlungen zurücksetzen
    update('orders', order.id, { payment_status: 'failed' });
    updateStatus(order.id, { status: 'cancelled' }, 'Zahlungssystem');
    for (const item of order.items) {
      if (item.negotiation_id) update('negotiations', item.negotiation_id, { status: 'accepted', updated_at: nowSql() });
    }
    throw new Error(`${payment.message} Bitte versuchen Sie es erneut oder wählen Sie eine andere Zahlungsart.`);
  }
  update('orders', order.id, {
    payment_status: payment.status,
    payment_reference: payment.reference,
    status: 'confirmed',
    updated_at: nowSql(),
  });
  logEvent(order.id, 'status', 'Auftrag bestätigt.');
  return { order: getById(order.id), payment };
}

function getById(id) {
  const order = one('SELECT * FROM orders WHERE id = ?', id);
  if (!order) return null;
  order.items = all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', id);
  for (const item of order.items) item.open_qty = item.quantity - item.cancelled_qty;
  order.events = all('SELECT * FROM order_events WHERE order_id = ? ORDER BY id', id);
  order.contract = JSON.parse(order.contract_snapshot);
  order.needsShipping = order.items.some((i) => i.open_qty > 0 && getType(i.object_type).requiresShipping);
  return order;
}

// ---------- Stornierung einzelner Positionen ----------
// Nur Produktarten mit der Regel `cancellable` (physische Güter, siehe objectTypes.js).
// Kunden dürfen stornieren, solange die Ware noch nicht an die Logistik übergeben wurde;
// das Backoffice zusätzlich während "In Bearbeitung" (Logistikpartner muss informiert werden).
const CANCEL_ALLOWED_STATUS = {
  customer: ['received', 'confirmed'],
  admin: ['received', 'confirmed', 'processing'],
};

// Wie viele Stück dieser Position darf `by` ('customer' | 'admin') noch stornieren? 0 = nicht stornierbar
function cancellableQty(order, item, by = 'customer') {
  if (!getType(item.object_type).cancellable) return 0;
  if (!CANCEL_ALLOWED_STATUS[by].includes(order.status)) return 0;
  return item.quantity - item.cancelled_qty;
}

function cancelItem(orderId, itemId, quantity, { by = 'customer', actor, reason } = {}) {
  return transaction(() => {
    const order = getById(orderId);
    const item = order?.items.find((i) => i.id === itemId);
    if (!item) throw new Error('Position nicht gefunden.');
    if (!getType(item.object_type).cancellable) throw new Error('Nur physische Produkte können storniert werden.');
    const maxQty = cancellableQty(order, item, by);
    if (!maxQty) {
      throw new Error(by === 'customer'
        ? 'Die Bestellung wurde bereits an den Versand übergeben und kann nicht mehr online storniert werden. Bitte kontaktieren Sie den Kundenservice.'
        : 'In diesem Bestellstatus ist keine Stornierung mehr möglich.');
    }
    const qty = quantity || maxQty;
    if (!Number.isInteger(qty) || qty < 1 || qty > maxQty) throw new Error(`Bitte eine Menge zwischen 1 und ${maxQty} angeben.`);

    run('UPDATE order_items SET cancelled_qty = cancelled_qty + ? WHERE id = ?', qty, item.id);
    if (item.product_id) run('UPDATE products SET stock = stock + ? WHERE id = ?', qty, item.product_id);

    // Summen neu berechnen. Versandkosten entfallen nur, wenn nichts Versandpflichtiges mehr übrig ist;
    // sie werden nie nachträglich erhöht (z. B. wenn die Versandkostenfrei-Grenze unterschritten wird).
    item.open_qty -= qty;
    const remaining = order.items.filter((i) => i.open_qty > 0);
    const subtotal = remaining.reduce((sum, i) => sum + i.open_qty * i.unit_price_cents, 0);
    const shipping = remaining.some((i) => getType(i.object_type).requiresShipping) ? order.shipping_cents : 0;
    const total = subtotal + shipping;
    const refund = order.payment_status === 'paid' ? order.total_cents - total : 0;
    const money = (cents) => formatMoney(cents, settings.get('currency'));

    const changes = {
      subtotal_cents: subtotal,
      shipping_cents: shipping,
      total_cents: total,
      tax_cents: includedTax(total, order.contract.totals.taxRate),
      refunded_cents: order.refunded_cents + refund,
      updated_at: nowSql(),
    };
    logEvent(order.id, 'cancellation', `${qty} × ${item.name} storniert${reason ? ` (Grund: ${reason})` : ''}. Lagerbestand zurückgebucht. Neue Summe: ${money(total)}.`, actor);
    if (refund > 0) logEvent(order.id, 'refund', `Erstattung über ${money(refund)} veranlasst.`, actor);
    if (order.status === 'processing') logEvent(order.id, 'edi', 'Hinweis: Bestellung liegt bereits beim Logistikpartner – Stornierung dort melden.', actor);
    if (!remaining.length) {
      changes.status = 'cancelled';
      if (order.payment_status === 'paid') changes.payment_status = 'refunded';
      logEvent(order.id, 'status', `Status: ${STATUS[order.status]} → ${STATUS.cancelled} (alle Positionen storniert)`, actor);
    }
    update('orders', order.id, changes);
    return getById(order.id);
  });
}

const getByNumber = (number) => {
  const row = one('SELECT id FROM orders WHERE order_number = ?', number);
  return row ? getById(row.id) : null;
};

function list({ status, q } = {}) {
  const where = [];
  const params = [];
  if (status) { where.push('status = ?'); params.push(status); }
  if (q) { where.push('(order_number LIKE ? OR email LIKE ? OR last_name LIKE ? OR company LIKE ?)'); params.push(...Array(4).fill(`%${q}%`)); }
  return all(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC`, ...params);
}

const listForCustomer = (customerId) => all('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC', customerId);

// Statusänderung durch Backoffice oder Logistik-Schnittstelle
function updateStatus(id, { status, payment_status, carrier, tracking_number }, actor) {
  const order = one('SELECT * FROM orders WHERE id = ?', id);
  if (!order) throw new Error('Bestellung nicht gefunden.');
  const changes = { updated_at: nowSql() };
  if (status && status !== order.status) {
    if (!STATUS[status]) throw new Error('Unbekannter Status.');
    changes.status = status;
    logEvent(id, 'status', `Status: ${STATUS[order.status]} → ${STATUS[status]}`, actor);
    // Storno: Lagerbestand zurückbuchen
    if (status === 'cancelled') {
      for (const item of all('SELECT * FROM order_items WHERE order_id = ?', id)) {
        // bereits einzeln stornierte Mengen wurden schon zurückgebucht
        const openQty = item.quantity - item.cancelled_qty;
        if (item.product_id && openQty > 0 && getType(item.object_type).tracksStock) run('UPDATE products SET stock = stock + ? WHERE id = ?', openQty, item.product_id);
      }
      logEvent(id, 'stock', 'Lagerbestand zurückgebucht.', actor);
    }
  }
  if (payment_status && payment_status !== order.payment_status) {
    changes.payment_status = payment_status;
    logEvent(id, 'payment', `Zahlungsstatus: ${payment_status}`, actor);
  }
  if (carrier !== undefined && carrier !== order.carrier) changes.carrier = carrier || null;
  if (tracking_number !== undefined && tracking_number !== order.tracking_number) {
    changes.tracking_number = tracking_number || null;
    if (tracking_number) logEvent(id, 'tracking', `Sendungsnummer: ${carrier || order.carrier || ''} ${tracking_number}`.trim(), actor);
  }
  update('orders', id, changes);
  return getById(id);
}

// Download eines digitalen Guts über das geheime Token
function findDownload(token) {
  return one(
    `SELECT oi.*, o.payment_status, o.status AS order_status, p.download_file
     FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id
     WHERE oi.download_token = ?`,
    token,
  );
}

function stats() {
  return one(`SELECT
      (SELECT COUNT(*) FROM orders) AS orders,
      (SELECT COALESCE(SUM(total_cents), 0) FROM orders WHERE status != 'cancelled') AS revenue,
      (SELECT COUNT(*) FROM orders WHERE status IN ('received', 'confirmed', 'processing')) AS open_orders,
      (SELECT COUNT(*) FROM orders WHERE payment_status = 'pending' AND status != 'cancelled') AS unpaid,
      (SELECT COUNT(*) FROM products WHERE active = 1) AS products,
      (SELECT COUNT(*) FROM customers) AS customers,
      (SELECT COUNT(*) FROM customers WHERE status = 'pending') AS pending_customers,
      (SELECT COUNT(*) FROM negotiations WHERE status = 'open') AS open_negotiations,
      (SELECT COUNT(*) FROM tickets WHERE status = 'open') AS open_tickets`);
}

module.exports = {
  STATUS, place, getById, getByNumber, list, listForCustomer, updateStatus, logEvent, findDownload, stats,
  cancellableQty, cancelItem,
};
