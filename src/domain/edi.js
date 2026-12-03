// ANFORDERUNG: Technische & organisatorische Kapazität -> "Schnittstellen-Standards (z. B. XML/EDIFACT)"
// ANFORDERUNG: Abwicklungs- & Supportsysteme -> "Digitale Logistik-Anbindung (EDI)"
//
// - productsToXml():  Produktkatalog als XML (an BMEcat angelehnt) für Marktplätze/Einkaufssysteme
// - orderToXml():     Bestellung als XML
// - orderToEdifact(): Bestellung als UN/EDIFACT ORDERS D.96A für den Logistikpartner
// - sendToLogistics(): legt die EDIFACT-Datei im Postausgang (data/edi-outbox) ab.
//   In der Praxis würde diese Datei per AS2, SFTP oder VAN übertragen.
const fs = require('node:fs');
const path = require('node:path');
const { create } = require('xmlbuilder2');
const config = require('../config');
const settings = require('./settings');
const { getType } = require('./objectTypes');
const { parseSpecs } = require('./products');

const money = (cents) => (cents / 100).toFixed(2);
// Noch gültige Menge einer Position (abzüglich stornierter Stück)
const openQty = (item) => item.quantity - (item.cancelled_qty || 0);

// ---------- XML ----------
function productsToXml(products) {
  const root = create({ version: '1.0', encoding: 'UTF-8' }).ele('CATALOG', { version: '1.0', generator: 'eshop-modul' });
  root.ele('HEADER')
    .ele('SUPPLIER_NAME').txt(settings.get('shop_name')).up()
    .ele('CURRENCY').txt(settings.get('currency')).up()
    .ele('GENERATION_DATE').txt(new Date().toISOString()).up();
  const articles = root.ele('ARTICLES');
  for (const p of products) {
    const a = articles.ele('ARTICLE');
    a.ele('SUPPLIER_AID').txt(p.sku);
    a.ele('SHORT_DESCRIPTION').txt(p.name);
    a.ele('DESCRIPTION_LONG').txt(p.description || '');
    a.ele('OBJECT_TYPE').txt(p.object_type);
    a.ele('CATEGORY').txt(p.category_name || '');
    a.ele('MANUFACTURER').txt(p.supplier_name || '');
    a.ele('PRICE', { type: 'gros_list', currency: settings.get('currency'), tax: settings.getNumber('tax_rate') / 100 }).txt(money(p.price_cents));
    a.ele('STOCK').txt(getType(p.object_type).tracksStock ? String(p.stock) : 'unlimited');
    a.ele('DELIVERY_TIME').txt(String(p.delivery_days));
    a.ele('QUALITY').txt(p.quality || '');
    a.ele('INTENDED_USE').txt(p.intended_use || '');
    const features = a.ele('FEATURES');
    for (const [name, value] of Object.entries(parseSpecs(p.specifications))) features.ele('FEATURE', { name }).txt(String(value));
  }
  return root.end({ prettyPrint: true });
}

function orderToXml(order) {
  const root = create({ version: '1.0', encoding: 'UTF-8' }).ele('ORDER', { number: order.order_number, date: order.created_at });
  root.ele('BUYER')
    .ele('COMPANY').txt(order.company || '').up()
    .ele('NAME').txt(`${order.first_name} ${order.last_name}`).up()
    .ele('EMAIL').txt(order.email).up()
    .ele('STREET').txt(order.street || '').up()
    .ele('ZIP').txt(order.zip || '').up()
    .ele('CITY').txt(order.city || '').up()
    .ele('COUNTRY').txt(order.country || '').up();
  root.ele('STATUS', { payment: order.payment_status }).txt(order.status);
  const items = root.ele('ITEMS');
  for (const i of order.items) {
    items.ele('ITEM', { sku: i.sku, object_type: i.object_type })
      .ele('NAME').txt(i.name).up()
      .ele('QUANTITY').txt(String(openQty(i))).up()
      .ele('CANCELLED_QUANTITY').txt(String(i.cancelled_qty || 0)).up()
      .ele('UNIT_PRICE').txt(money(i.unit_price_cents)).up();
  }
  root.ele('TOTALS')
    .ele('SUBTOTAL').txt(money(order.subtotal_cents)).up()
    .ele('SHIPPING').txt(money(order.shipping_cents)).up()
    .ele('TAX').txt(money(order.tax_cents)).up()
    .ele('TOTAL', { currency: settings.get('currency') }).txt(money(order.total_cents));
  return root.end({ prettyPrint: true });
}

// ---------- UN/EDIFACT ----------
// Sonderzeichen ? + : ' müssen mit dem Freigabezeichen ? maskiert werden.
const esc = (value) => String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/([?+:'])/g, '?$1');

function orderToEdifact(order, { senderId, receiverId } = {}) {
  senderId ||= settings.get('edi_sender_id');
  receiverId ||= settings.get('edi_receiver_id');
  const created = new Date(String(order.created_at).replace(' ', 'T') + 'Z');
  const iso = created.toISOString();
  const yymmdd = iso.slice(2, 10).replace(/-/g, '');
  const hhmm = iso.slice(11, 16).replace(':', '');
  const ccyymmdd = iso.slice(0, 10).replace(/-/g, '');
  const interchangeRef = String(order.id).padStart(8, '0');

  // Nur versandpflichtige, nicht vollständig stornierte Positionen gehen an die Logistik
  const shippable = order.items.filter((i) => getType(i.object_type).requiresShipping && openQty(i) > 0);
  const name = esc(order.company || `${order.first_name} ${order.last_name}`);
  const address = `${name}+${esc(order.street)}+${esc(order.city)}++${esc(order.zip)}+${esc(order.country)}`;

  const message = [
    `UNH+1+ORDERS:D:96A:UN`,
    `BGM+220+${esc(order.order_number)}+9`,
    `DTM+137:${ccyymmdd}:102`,
    `NAD+BY+++${address}`,
    `NAD+DP+++${address}`,
    `CUX+2:${esc(settings.get('currency'))}:9`,
  ];
  shippable.forEach((item, idx) => {
    message.push(
      `LIN+${idx + 1}++${esc(item.sku)}:SA`,
      `IMD+F++:::${esc(item.name)}`,
      `QTY+21:${openQty(item)}`,
      `PRI+AAB:${money(item.unit_price_cents)}`,
    );
  });
  message.push('UNS+S', `MOA+86:${money(order.total_cents)}`, `CNT+2:${shippable.length}`);
  message.push(`UNT+${message.length + 1}+1`); // Anzahl Segmente inkl. UNH und UNT

  const segments = [
    "UNA:+.? ",
    `UNB+UNOC:3+${esc(senderId)}:14+${esc(receiverId)}:14+${yymmdd}:${hhmm}+${interchangeRef}`,
    ...message,
    `UNZ+1+${interchangeRef}`,
  ];
  // UNA ist ein Service-String ohne Segment-Endezeichen danach
  return segments[0] + "'" + '\n' + segments.slice(1).map((s) => s + "'").join('\n') + '\n';
}

function sendToLogistics(order) {
  if (!order.needsShipping) throw new Error('Diese Bestellung enthält keine versandpflichtigen Artikel.');
  const file = path.join(config.EDI_OUTBOX_DIR, `ORDERS_${order.order_number}.edi`);
  fs.writeFileSync(file, orderToEdifact(order), 'utf8');
  return path.basename(file);
}

const listOutbox = () =>
  fs.readdirSync(config.EDI_OUTBOX_DIR)
    .filter((f) => f.endsWith('.edi'))
    .map((f) => ({ name: f, size: fs.statSync(path.join(config.EDI_OUTBOX_DIR, f)).size, mtime: fs.statSync(path.join(config.EDI_OUTBOX_DIR, f)).mtime }))
    .sort((a, b) => b.mtime - a.mtime);

module.exports = { productsToXml, orderToXml, orderToEdifact, sendToLogistics, listOutbox, esc };
