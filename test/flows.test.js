// End-to-End-Tests der Kernabläufe gegen eine frische Test-Datenbank.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

const dbFile = path.join(os.tmpdir(), `eprocure-test-${process.pid}.sqlite`);
const uploadDir = path.join(os.tmpdir(), `eprocure-uploads-${process.pid}`);
process.env.DB_FILE = dbFile;
process.env.UPLOAD_DIR = uploadDir;

const app = require('../src/app');
const { db, init } = require('../src/db/db');

let server;
let base;

before(async () => {
  await init();
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  server.close();
  await db.destroy();
  fs.rmSync(dbFile, { force: true });
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

// Minimaler Browser mit Session-Cookie
function client() {
  let cookie = '';
  async function request(method, url, body, headers = {}) {
    const form = body instanceof FormData; // Datei-Uploads: fetch setzt den multipart-Header selbst
    const plain = body && typeof body === 'object' && !form;
    const res = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: { cookie, ...(plain ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...headers },
      body: plain ? new URLSearchParams(body).toString() : body,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  }
  return {
    get: (url, headers) => request('GET', url, null, headers),
    post: (url, body, headers) => request('POST', url, body, headers),
    login: (email, password) => request('POST', '/login', { email, password }),
  };
}

test('Gast sieht nur den offenen Markt, Markt-Stufen nur für Admin sichtbar', async () => {
  const c = client();
  const list = await c.get('/produkte');
  assert.doesNotMatch((await c.get('/')).text, /Offener Markt|Marktzugang/);
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  assert.match((await admin.get('/')).text, /Offener Markt/);
  assert.match(list.text, /Monster Grappler Wilds/);
  assert.doesNotMatch(list.text, /Händlerpaket/);
  const monitor = await db('products').where({ sku: 'CS2-LAN25' }).first();
  assert.strictEqual((await c.get(`/produkte/${monitor.id}`)).status, 404);
});

test('Geschäftskunde sieht beschränkten, aber nicht geschlossenen Markt', async () => {
  const c = client();
  await c.login('einkauf@mueller-gmbh.de', 'b2b123');
  const list = await c.get('/produkte');
  assert.match(list.text, /Händlerpaket/);
  assert.doesNotMatch(list.text, /Collector/);
});

test('Suche und Filter nach Objekttyp', async () => {
  const c = client();
  const res = await c.get('/produkte?type=digital&q=peacecraft');
  assert.match(res.text, /World of Peacecraft/);
  assert.match(res.text, /tag type-digital/);
  assert.doesNotMatch(res.text, /tag type-physical/);
});

test('Digitale Bestellung: kein Versand, Lizenzschlüssel sofort', async () => {
  const c = client();
  await c.login('kunde@mail.de', 'kunde123');
  const p = await db('products').where({ sku: 'WOW-PC-D' }).first();
  await c.post('/warenkorb/add', { product_id: p.id, quantity: 1 });
  // Ohne Zustimmung zum Erlöschen des Widerrufsrechts (§ 356 Abs. 5 BGB) keine Bestellung
  let res = await c.post('/warenkorb/kasse', { payment_method: 'paypal' });
  assert.match(res.text, /Widerrufsrecht verzichten/);
  res = await c.post('/warenkorb/kasse', { payment_method: 'paypal', consent_digital: '1' });
  assert.strictEqual(res.status, 302);
  const order = await c.get(res.location);
  assert.match(order.text, /[0-9A-F]{5}-[0-9A-F]{5}-[0-9A-F]{5}-[0-9A-F]{5}/);
  assert.match(order.text, /Abgeschlossen/);
});

test('Gastbestellung ohne Konto: E-Mail + Rechnungsadresse, Code sofort sichtbar', async () => {
  const c = client();
  const p = await db('products').where({ sku: 'ELR-PS5-D' }).first();
  await c.post('/warenkorb/add', { product_id: p.id, quantity: 1 });
  assert.match((await c.get('/warenkorb/kasse')).text, /Als Gast bestellen/);
  const users = (await db('users').count({ n: '*' }).first()).n;
  let res = await c.post('/warenkorb/kasse?gast=1', { name: 'Gina Gast', email: 'kein-at', billing_address: 'Weg 1, 12345 Ort', payment_method: 'paypal', consent_digital: '1' });
  assert.match(res.text, /gültige E-Mail/);
  res = await c.post('/warenkorb/kasse?gast=1', { name: 'Gina Gast', email: 'gina@example.org', billing_address: 'Weg 1, 12345 Ort', payment_method: 'paypal', consent_digital: '1' });
  assert.strictEqual(res.status, 302);
  assert.match(res.location, /^\/warenkorb\/bestellung\/\d+/);
  const page = await c.get(res.location);
  assert.match(page.text, /[0-9A-F]{5}-[0-9A-F]{5}-[0-9A-F]{5}-[0-9A-F]{5}/);
  assert.match(page.text, /gina@example\.org/);
  assert.strictEqual((await db('users').count({ n: '*' }).first()).n, users, 'es wird kein Konto angelegt');
  const order = await db('orders').where({ email: 'gina@example.org' }).first();
  assert.strictEqual(order.user_id, null);
  assert.strictEqual(order.billing_address, 'Weg 1, 12345 Ort');
  // Eine fremde Sitzung sieht die Gastbestellung nicht
  assert.strictEqual((await client().get(res.location)).status, 404);
});

test('Rabattcode an der Kasse, Admin legt Codes an und deaktiviert sie', async () => {
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  await admin.post('/admin/rabattcodes', { code: 'test50', percent: '50', max_uses: '1' });
  assert.ok(await db('discount_codes').where({ code: 'TEST50', percent: 50 }).first());

  const c = client();
  await c.login('kunde@mail.de', 'kunde123');
  const p = await db('products').where({ sku: 'BG3-PC-CD' }).first();
  await c.post('/warenkorb/add', { product_id: p.id, quantity: 1 });
  await c.post('/warenkorb/rabatt', { code: 'gibtsnicht' });
  assert.doesNotMatch((await c.get('/warenkorb/kasse')).text, /Rabatt GIBTSNICHT/);
  await c.post('/warenkorb/rabatt', { code: 'test50' });
  assert.match((await c.get('/warenkorb/kasse')).text, /Rabatt TEST50/);
  const res = await c.post('/warenkorb/kasse', { payment_method: 'paypal', address: 'Teststr. 1' });
  const id = res.location.split('/').pop().split('?')[0];
  const order = await db('orders').where({ id }).first();
  assert.strictEqual(Number(order.discount), Math.round(Number(p.price) * 50) / 100);
  assert.strictEqual(Number(order.total), Math.round((Number(p.price) - Number(order.discount) + Number(order.shipping_cost)) * 100) / 100);
  // Limit erreicht → Code nicht mehr gültig; Deaktivieren durch Admin
  assert.strictEqual(await (require('../src/services/orders').findDiscount('TEST50')), null);
  await admin.post('/admin/rabattcodes/WILLKOMMEN10', { action: 'toggle' });
  assert.strictEqual(Boolean((await db('discount_codes').where({ code: 'WILLKOMMEN10' }).first()).active), false);
});

test('Box mit Code: Versand, Code liegt bei, keine Rückerstattung', async () => {
  const c = client();
  await c.login('kunde@mail.de', 'kunde123');
  const p = await db('products').where({ sku: 'CS2-PC-B' }).first();
  await c.post('/warenkorb/add', { product_id: p.id, quantity: 1 });
  const res = await c.post('/warenkorb/kasse', { payment_method: 'paypal', address: 'Teststr. 1' });
  const page = await c.get(res.location);
  assert.match(page.text, /Code-Karte liegt der Box bei/);
  assert.match(page.text, /Bestätigung &amp; Code/);
  const id = res.location.split('/').pop().split('?')[0];
  await c.post(`/konto/bestellungen/${id}/erstatten`, {});
  assert.notStrictEqual((await db('orders').where({ id }).first()).status, 'storniert');
});

test('CD-Version kann erstattet werden, Bestand wird zurückgebucht', async () => {
  const c = client();
  await c.login('kunde@mail.de', 'kunde123');
  const p = await db('products').where({ sku: 'ELR-PC-CD' }).first();
  await c.post('/warenkorb/add', { product_id: p.id, quantity: 1 });
  const res = await c.post('/warenkorb/kasse', { payment_method: 'paypal', address: 'Teststr. 1' });
  const id = res.location.split('/').pop().split('?')[0];
  assert.strictEqual((await db('products').where({ id: p.id }).first()).stock, p.stock - 1);
  await c.post(`/konto/bestellungen/${id}/erstatten`, {});
  assert.strictEqual((await db('orders').where({ id }).first()).status, 'storniert');
  assert.strictEqual((await db('products').where({ id: p.id }).first()).stock, p.stock);
});

test('Privatkunde darf nicht auf Rechnung kaufen, Kreditkarte wird geprüft', async () => {
  const c = client();
  await c.login('kunde@mail.de', 'kunde123');
  const p = await db('products').where({ sku: 'MHW-PC-CD' }).first();
  await c.post('/warenkorb/add', { product_id: p.id, quantity: 2 });
  let res = await c.post('/warenkorb/kasse', { payment_method: 'rechnung', address: 'Teststr. 1' });
  assert.match(res.text, /nicht zur Verfügung/);
  res = await c.post('/warenkorb/kasse', { payment_method: 'kreditkarte', card_number: '4000 0000 0000 0002', address: 'Teststr. 1' });
  assert.match(res.text, /abgelehnt/);
  res = await c.post('/warenkorb/kasse', { payment_method: 'kreditkarte', card_number: '4111 1111 1111 1111', address: 'Teststr. 1' });
  assert.strictEqual(res.status, 302);
  assert.strictEqual((await db('products').where({ id: p.id }).first()).stock, 498);
});

test('Verhandlung → Gegenangebot → Vertrag → Abruf als Bestellung', async () => {
  const c = client();
  await c.login('einkauf@mueller-gmbh.de', 'b2b123');
  const p = await db('products').where({ sku: 'MHW-H20' }).first();
  let res = await c.post('/verhandlungen', { product_id: p.id, price: 1000, quantity: 10 });
  const negUrl = res.location;
  const neg = await c.get(negUrl);
  assert.match(neg.text, /gegenangebot/);
  res = await c.post(`${negUrl}/annehmen`, {});
  const accepted = await c.get(negUrl);
  assert.match(accepted.text, /Vertrag <strong>K-/);
  const contract = await db('contracts').orderBy('id', 'desc').first();
  res = await c.post(`/verhandlungen/vertrag/${contract.id}/abrufen`, { payment_method: 'rechnung', address: 'Industriestr. 5' });
  assert.strictEqual(res.status, 302);
  const order = await db('orders').orderBy('id', 'desc').first();
  assert.strictEqual(Number(order.subtotal), Number(contract.total));
  assert.strictEqual(order.status, 'in_kommissionierung');
});

test('EDIFACT ORDERS über API, Versand erzeugt DESADV', async () => {
  const c = client();
  const edi = "UNA:+.? '\nUNB+UNOC:3+X+Y+261029:1200+1'\nUNH+1+ORDERS:D:96A:UN'\nBGM+220+PO-1+9'\nLIN+1++MHW-PC-CD:SA'\nQTY+21:3'\nUNT+5+1'\nUNZ+1+1'";
  let res = await c.post('/api/v1/orders/edifact', edi, { 'content-type': 'application/edifact' });
  assert.strictEqual(res.status, 401);
  res = await c.post('/api/v1/orders/edifact', edi, { 'content-type': 'application/edifact', 'x-api-key': 'demo-b2b-key' });
  assert.strictEqual(res.status, 201);
  const { order_no } = JSON.parse(res.text);
  const order = await db('orders').where({ order_no }).first();

  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  await admin.post(`/admin/bestellungen/${order.id}`, { action: 'ship' });
  const desadv = await c.get(`/api/v1/orders/${order_no}/desadv`, { 'x-api-key': 'demo-b2b-key' });
  assert.match(desadv.text, /UNH\+1\+DESADV/);
  assert.match(desadv.text, /MHW-PC-CD/);
});

test('XML-Katalog Export und Import durch Datenpflege', async () => {
  const c = client();
  const xml = await c.get('/api/v1/catalog.xml');
  assert.match(xml.text, /<SUPPLIER_AID>WOW-PC-D<\/SUPPLIER_AID>/);
  assert.doesNotMatch(xml.text, /WOW-CE/);

  const staff = client();
  await staff.login('pflege@shop.de', 'pflege123');
  await staff.post('/admin/schnittstellen/xml-import', {
    xml: '<CATALOG><ARTICLES><ARTICLE><SUPPLIER_AID>NEW-1</SUPPLIER_AID><DESCRIPTION_SHORT>Neu</DESCRIPTION_SHORT><OBJECT_TYPE>digital</OBJECT_TYPE><PRICE>9.99</PRICE></ARTICLE></ARTICLES></CATALOG>',
  });
  assert.ok(await db('products').where({ sku: 'NEW-1', object_type: 'digital' }).first());
  assert.strictEqual((await staff.get('/admin/nutzer')).status, 403);
});

test('Registrierung als Geschäftskunde und Freigabe durch Admin', async () => {
  const c = client();
  await c.post('/registrieren', { name: 'Test', email: 'b2b@test.de', password: 'geheim1', account_type: 'business', company: 'T GmbH', vat_id: 'DE1' });
  let user = await db('users').where({ email: 'b2b@test.de' }).first();
  assert.strictEqual(user.access_level, 'open');
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  await admin.post(`/admin/nutzer/${user.id}`, { action: 'approve' });
  user = await db('users').where({ email: 'b2b@test.de' }).first();
  assert.strictEqual(user.access_level, 'restricted');
});

test('Support-Ticket mit Antwort', async () => {
  const c = client();
  await c.login('kunde@mail.de', 'kunde123');
  const res = await c.post('/support', { subject: 'Lieferung?', category: 'Lieferung', body: 'Wo ist mein Paket?' });
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  const id = res.location.split('/').pop();
  await admin.post(`/admin/tickets/${id}`, { body: 'Ist unterwegs.' });
  assert.match((await c.get(res.location)).text, /Ist unterwegs/);
});

test('Alle Seiten rendern ohne Fehler', async () => {
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  for (const url of ['/', '/produkte', '/produkte/1', '/partner', '/partner/1', '/support', '/warenkorb', '/konto', '/konto/bestellungen',
    '/konto/praeferenzen', '/konto/zugang', '/verhandlungen', '/admin', '/admin/produkte', '/admin/produkte/neu', '/admin/produkte/1',
    '/admin/lieferanten', '/admin/nutzer', '/admin/bestellungen', '/admin/bestellungen/1', '/admin/verhandlungen', '/admin/tickets',
    '/admin/tickets/1', '/admin/schnittstellen', '/admin/rabattcodes', '/produkte?deals=1', '/produkte?category=3', '/impressum', '/agb', '/datenschutz', '/widerruf', '/versand-zahlung', '/verhandlungen/1', '/verhandlungen/vertrag/1', '/api/v1', '/api/v1/products']) {
    const res = await admin.get(url);
    assert.ok([200, 404].includes(res.status), `${url} → ${res.status}`);
    assert.doesNotMatch(res.text, /ReferenceError|TypeError/, url);
  }
});

test('Datenpflege bearbeitet ein Produkt inkl. Spezifikationen', async () => {
  const staff = client();
  await staff.login('pflege@shop.de', 'pflege123');
  const p = await db('products').where({ sku: 'MHW-PC-CD' }).first();
  const body = new URLSearchParams({
    sku: p.sku, name: 'Ergonomische Maus Pro', object_type: 'physical', price: '44.90', stock: '10', quality: 'Premium',
    access_level: 'open', active: '1', weight_kg: '0.1', delivery_days: '2',
  });
  body.append('spec_name', 'DPI'); body.append('spec_value', '3200');
  body.append('spec_name', ''); body.append('spec_value', '');
  const res = await staff.post(`/admin/produkte/${p.id}`, body.toString(), { 'content-type': 'application/x-www-form-urlencoded' });
  assert.strictEqual(res.status, 302);
  const updated = await db('products').where({ id: p.id }).first();
  assert.strictEqual(updated.name, 'Ergonomische Maus Pro');
  assert.deepStrictEqual(JSON.parse(updated.specs), { DPI: '3200' });
  assert.strictEqual(updated.updated_by, 2);
});

test('Versand: 5 € pauschal, ab 100 € Warenwert der Boxen kostenlos', () => {
  const { shippingCost } = require('../src/services/orders');
  assert.strictEqual(shippingCost([{ object_type: 'digital', unit_price: 300, quantity: 1 }]), 0);
  assert.strictEqual(shippingCost([{ object_type: 'semi_digital', unit_price: 64.99, quantity: 1 }]), 5);
  assert.strictEqual(shippingCost([{ object_type: 'physical', unit_price: 99.99, quantity: 1 }, { object_type: 'digital', unit_price: 50, quantity: 1 }]), 5);
  assert.strictEqual(shippingCost([{ object_type: 'physical', unit_price: 50, quantity: 2 }]), 0);
});

test('Bonität der Marktpartner nur für Admins, Alle Spiele nach Plattform gruppiert', async () => {
  const guest = client();
  for (const url of ['/partner', '/partner/1', '/produkte/1', '/api/v1/products']) {
    assert.doesNotMatch((await guest.get(url)).text, /Bonität|credit_|supplier_rating/, url);
  }
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  assert.match((await admin.get('/partner')).text, /Bonitätsscore/);
  const all = (await guest.get('/produkte')).text;
  const pos = ['>PC <', '>Xbox Series X|S <', '>PlayStation 5 <'].map((h) => all.indexOf(h));
  assert.ok(pos[0] > 0 && pos[0] < pos[1] && pos[1] < pos[2], `Reihenfolge PC, Xbox, PS5: ${pos}`);
});

test('Produktseite: Beschreibung, Systemanforderungen, Bilder, Bewertungen nur mit Konto', async () => {
  const pcProduct = await db('products').where({ sku: 'MHW-PC-D' }).first();
  const ps5Product = await db('products').where({ sku: 'MHW-PS5-CD' }).first();
  const guest = client();
  const page = (await guest.get(`/produkte/${pcProduct.id}`)).text;
  for (const part of ['Über das Produkt', 'Systemanforderungen', 'Empfohlen', 'Bilder &amp; Inhalte', '/img/games/MHW/1.jpg', 'Bewertungen können nur mit Konto']) {
    assert.ok(page.includes(part), part);
  }
  assert.match((await guest.get(`/produkte/${ps5Product.id}`)).text, /Speicherplatz/);
  // Gast darf nicht bewerten
  const before = (await db('reviews').count({ n: '*' }).first()).n;
  const res = await guest.post(`/produkte/${pcProduct.id}/bewertungen`, { rating: '10', body: 'Spam' });
  assert.match(res.location, /^\/login/);
  assert.strictEqual((await db('reviews').count({ n: '*' }).first()).n, before);

  // Mit Konto: Bewertung gilt für das Spiel auf allen Plattformen, zweite Abgabe ändert sie nur
  const c = client();
  await c.login('neu@start-up.de', 'neu123');
  await c.post(`/produkte/${pcProduct.id}/bewertungen`, { rating: '11', body: 'zu hoch' });
  assert.strictEqual(await db('reviews').where({ user_id: 6 }).first(), undefined);
  await c.post(`/produkte/${pcProduct.id}/bewertungen`, { rating: '6', body: 'Ganz okay.' });
  await c.post(`/produkte/${ps5Product.id}/bewertungen`, { rating: '7', body: 'Doch besser als gedacht.' });
  const mine = await db('reviews').where({ user_id: 6, game_key: 'MHW' });
  assert.strictEqual(mine.length, 1);
  assert.strictEqual(mine[0].rating, 7);
  assert.match((await guest.get(`/produkte/${ps5Product.id}`)).text, /Doch besser als gedacht/);
});

test('Vorbestellung: im selben Monat Tage, sonst Datum; Startseite zeigt Banner ohne Gewinnspiel', async () => {
  const { releaseLabel } = require('../src/services/catalog');
  const now = new Date(2026, 10, 18); // 18. November 2026
  assert.strictEqual(releaseLabel(new Date(2026, 10, 19), now), 'Morgen');
  assert.strictEqual(releaseLabel(new Date(2026, 10, 30), now), 'In 12 Tagen');
  assert.strictEqual(releaseLabel(new Date(2026, 11, 9), now), '9. Dezember 2026');
  assert.strictEqual(releaseLabel(new Date(2027, 10, 20), now), '20. November 2027');
  const home = (await client().get('/')).text;
  assert.match(home, /Bald verfügbar/);
  assert.match(home, /Grand Theft Pilot 6/);
  assert.doesNotMatch(home, /Gewinn/i);
});

test('Backoffice-Link und Weiterleitung nur für Admin und Datenpflege', async () => {
  assert.strictEqual((await db('users').whereNull('role').count({ n: '*' }).first()).n, 0, 'jedes Konto hat eine Rolle');
  for (const [email, pw, staff] of [['admin@shop.de', 'admin123', true], ['pflege@shop.de', 'pflege123', true],
    ['kunde@mail.de', 'kunde123', false], ['einkauf@mueller-gmbh.de', 'b2b123', false], ['partner@konsortium.de', 'partner123', false]]) {
    const c = client();
    const login = await c.login(email, pw);
    assert.strictEqual(login.location, staff ? '/admin' : '/', email);
    assert.strictEqual(/Backoffice<\/a>/.test((await c.get('/')).text), staff, email);
  }
});

// 1×1-PNG für Upload-Tests
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
function listingForm(fields, files = [['cover.png', PNG]]) {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => f.append(k, v));
  files.forEach(([name, buf]) => f.append('photos', new Blob([buf]), name));
  return f;
}
const newListing = (title, price) => listingForm({ title, category_id: '3', object_type: 'physical', condition: 'wie_neu', asking_price: String(price), description: 'Box ohne Kratzer.' });

test('Marktplatz: Kunde bietet Spiel mit Fotos an, Shop verhandelt und kauft an', async () => {
  const seller = client();
  await seller.login('kunde@mail.de', 'kunde123');
  // Kein echtes Bild → abgelehnt, nichts gespeichert
  let res = await seller.post('/marktplatz/verkaufen', listingForm({ title: 'Fake', category_id: '3', object_type: 'physical', asking_price: '10' }, [['virus.png', Buffer.from('<script>alert(1)</script>')]]));
  assert.match(res.text, /kein JPG-, PNG- oder WebP-Bild/);
  assert.strictEqual(await db('listings').where({ title: 'Fake' }).first(), undefined);

  res = await seller.post('/marktplatz/verkaufen', newListing('Elden Squer PS5', 30));
  assert.strictEqual(res.status, 302);
  const id = Number(res.location.split('/').pop());
  const img = await db('listing_images').where({ listing_id: id }).first();
  assert.ok(img && /^[0-9a-f]{24}\.png$/.test(img.file) && fs.existsSync(path.join(uploadDir, img.file)), 'Foto gespeichert');
  const served = await fetch(`${base}/uploads/listings/${img.file}`);
  assert.strictEqual(served.headers.get('x-content-type-options'), 'nosniff');

  // Noch nicht öffentlich: Gäste und andere Kunden sehen es nicht
  assert.strictEqual((await client().get(`/marktplatz/${id}`)).status, 404);
  const other = client();
  await other.login('einkauf@mueller-gmbh.de', 'b2b123');
  assert.strictEqual((await other.get(`/marktplatz/${id}`)).status, 404);
  assert.strictEqual((await other.post(`/admin/ankauf/${id}`, { action: 'buy' })).status, 403);

  // Admin: Gegenangebot → Verkäufer antwortet mit neuem Preis → Admin erneut → Verkäufer nimmt an
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  assert.match((await admin.get('/admin/ankauf')).text, /Elden Squer PS5/);
  await admin.post(`/admin/ankauf/${id}`, { action: 'counter', price: '20', message: 'Mehr geht nicht.' });
  await seller.post(`/marktplatz/${id}/aktion`, { action: 'reply', price: '25', message: 'Treffen wir uns in der Mitte?' });
  let l = await db('listings').where({ id }).first();
  assert.strictEqual(l.status, 'angeboten');
  assert.strictEqual(Number(l.asking_price), 25);
  await admin.post(`/admin/ankauf/${id}`, { action: 'counter', price: '23' });
  await seller.post(`/marktplatz/${id}/aktion`, { action: 'accept_offer' });
  l = await db('listings').where({ id }).first();
  assert.strictEqual(l.status, 'angekauft');
  assert.strictEqual(Number(l.final_price), 23);
  assert.strictEqual((await db('listing_messages').where({ listing_id: id })).length, 5);
  // Angekauft = abgeschlossen: keine weiteren Aktionen
  await admin.post(`/admin/ankauf/${id}`, { action: 'release' });
  assert.strictEqual((await db('listings').where({ id }).first()).status, 'angekauft');
});

test('Marktplatz: Shop gibt frei, andere Kunden bieten oder kaufen direkt', async () => {
  const seller = client();
  await seller.login('kunde@mail.de', 'kunde123');
  const admin = client();
  await admin.login('admin@shop.de', 'admin123');
  const buyer = client();
  await buyer.login('einkauf@mueller-gmbh.de', 'b2b123');
  const bidder2 = client();
  await bidder2.login('partner@konsortium.de', 'partner123');

  // Angebot 1: freigeben, zwei Preisvorschläge, Verkäufer nimmt den von Bernd an
  let res = await seller.post('/marktplatz/verkaufen', newListing('Bulduck Gate 3 Box', 40));
  const a = Number(res.location.split('/').pop());
  await admin.post(`/admin/ankauf/${a}`, { action: 'release' });
  assert.match((await client().get('/marktplatz')).text, /Bulduck Gate 3 Box/, 'öffentlich sichtbar');
  await seller.post(`/marktplatz/${a}/aktion`, { action: 'bid', amount: '10' }); // eigenes Spiel
  await buyer.post(`/marktplatz/${a}/aktion`, { action: 'bid', amount: '45' }); // über Wunschpreis
  assert.strictEqual((await db('listing_bids').where({ listing_id: a })).length, 0);
  await buyer.post(`/marktplatz/${a}/aktion`, { action: 'bid', amount: '30', message: 'Abholung möglich?' });
  await bidder2.post(`/marktplatz/${a}/aktion`, { action: 'bid', amount: '28' });
  const bernd = await db('listing_bids').where({ listing_id: a, user_id: 4 }).first();
  // Nur der Verkäufer darf annehmen
  await bidder2.post(`/marktplatz/${a}/aktion`, { action: 'accept_bid', bid_id: String(bernd.id) });
  assert.strictEqual((await db('listings').where({ id: a }).first()).status, 'marktplatz');
  await seller.post(`/marktplatz/${a}/aktion`, { action: 'accept_bid', bid_id: String(bernd.id) });
  let l = await db('listings').where({ id: a }).first();
  assert.strictEqual(l.status, 'verkauft');
  assert.strictEqual(l.buyer_id, 4);
  assert.strictEqual(Number(l.final_price), 30);
  assert.strictEqual((await db('listing_bids').where({ listing_id: a, user_id: 5 }).first()).status, 'abgelehnt');
  assert.match((await buyer.get('/marktplatz/meine')).text, /Bulduck Gate 3 Box/);

  // Angebot 2: Direktkauf; ein zweiter Kauf scheitert
  res = await seller.post('/marktplatz/verkaufen', newListing('Battlekasten 6 CD', 15));
  const b = Number(res.location.split('/').pop());
  await admin.post(`/admin/ankauf/${b}`, { action: 'release' });
  await seller.post(`/marktplatz/${b}/aktion`, { action: 'buy' });
  assert.strictEqual((await db('listings').where({ id: b }).first()).status, 'marktplatz', 'eigenes Spiel nicht kaufbar');
  await bidder2.post(`/marktplatz/${b}/aktion`, { action: 'buy' });
  await buyer.post(`/marktplatz/${b}/aktion`, { action: 'buy' });
  l = await db('listings').where({ id: b }).first();
  assert.strictEqual(l.status, 'verkauft');
  assert.strictEqual(l.buyer_id, 5);
  assert.strictEqual(Number(l.final_price), 15);

  // Gäste sehen den Marktplatz, müssen sich zum Kaufen anmelden
  const guest = client();
  assert.strictEqual((await guest.post(`/marktplatz/${a}/aktion`, { action: 'buy' })).status, 302);
  assert.match((await guest.get('/marktplatz/verkaufen')).location, /^\/login/);
  for (const url of ['/marktplatz', '/marktplatz/meine', `/marktplatz/${a}`, '/admin/ankauf', '/admin/ankauf?status=verkauft', '/verhandlungen']) {
    const page = await admin.get(url);
    assert.strictEqual(page.status, 200, url);
    assert.doesNotMatch(page.text, /ReferenceError|TypeError/, url);
  }
});

test('Marktplatz: „gebraucht“ nur bei Box mit CD, Codes nur unbenutzt', async () => {
  const seller = client();
  await seller.login('kunde@mail.de', 'kunde123');
  const offer = (object_type, condition) => seller.post('/marktplatz/verkaufen',
    listingForm({ title: `Test ${object_type} ${condition}`, category_id: '1', object_type, condition, asking_price: '9' }, []));
  const rejected = [['digital', 'gebraucht'], ['digital', 'wie_neu'], ['semi_digital', 'gebraucht']];
  const accepted = [['digital', 'neu'], ['semi_digital', 'neu'], ['semi_digital', 'wie_neu'], ['physical', 'neu'], ['physical', 'wie_neu'], ['physical', 'gebraucht']];
  for (const [type, cond] of rejected) {
    const res = await offer(type, cond);
    assert.strictEqual(res.status, 400, `${type}/${cond} abgelehnt`);
    assert.match(res.text, /unbenutzt|nicht eingelöst/);
  }
  for (const [type, cond] of accepted) assert.strictEqual((await offer(type, cond)).status, 302, `${type}/${cond} erlaubt`);
  // Das Formular kennt die Regel ebenfalls
  assert.match((await seller.get('/marktplatz/verkaufen')).text, /value="gebraucht" data-types="physical"/);
});

test('„Passt zu dir“: nicht in Spielelisten, aber auf Startseite und Produktseite mit Begründung', async () => {
  const { score } = require('../src/services/matching');
  const prefs = { category_id: 2, object_type: 'digital', max_price: 500, min_quality: 'Premium' }; // alte Präferenz mit Qualität
  assert.deepStrictEqual(score({ category_id: 2, object_type: 'digital', price: 70, quality: 'Standard' }, prefs), { score: 100, reasons: ['Deine Plattform', 'Deine Edition', 'Im Budget'] });
  assert.strictEqual(score({ category_id: 1, object_type: 'semi_digital', price: 75, quality: 'Premium' }, prefs).score, 35, 'Qualität zählt nicht mehr');

  const c = client();
  await c.login('einkauf@mueller-gmbh.de', 'b2b123');
  for (const url of ['/produkte', '/produkte?category=2', '/produkte?deals=1']) assert.doesNotMatch((await c.get(url)).text, /Passt zu dir|% Match/, url);
  const home = (await c.get('/')).text;
  assert.match(home, /Für dich empfohlen/);
  assert.match(home, /Passt zu dir/);
  assert.match(home, /Deine Plattform · Deine Edition · Im Budget/);
  const p = await db('products').where({ sku: 'MHW-XB-D' }).first();
  assert.match((await c.get(`/produkte/${p.id}`)).text, /Passt zu dir[\s\S]*Deine Plattform · Deine Edition · Im Budget/);
  assert.doesNotMatch((await c.get('/konto/praeferenzen')).text, /Mindestqualität|Güterart/);
});

test('Warenkorb: Entfernen-Button, Versandhinweis nur bei Boxen', async () => {
  const c = client();
  const code = await db('products').where({ sku: 'ELR-PC-D' }).first();
  const box = await db('products').where({ sku: 'ELR-PC-CD' }).first(); // 49,99 €
  await c.post('/warenkorb/add', { product_id: code.id, quantity: 1 });
  let page = (await c.get('/warenkorb')).text;
  assert.doesNotMatch(page, /Menge 0|Versand 5 € pauschal|bis zum kostenlosen Versand|Versandkostenfrei/);
  assert.match(page, /Entfernen/);
  await c.post('/warenkorb/add', { product_id: box.id, quantity: 1 });
  assert.match((await c.get('/warenkorb')).text, /Noch 50,01\s€ bis zum kostenlosen Versand/);
  await c.post('/warenkorb/update', { product_id: box.id, quantity: 3 });
  assert.match((await c.get('/warenkorb')).text, /✓ Versandkostenfrei/);
  await c.post('/warenkorb/update', { product_id: box.id, quantity: 0 }); // „Entfernen“
  page = (await c.get('/warenkorb')).text;
  assert.doesNotMatch(page, new RegExp(`/produkte/${box.id}"`));
  assert.match(page, new RegExp(`/produkte/${code.id}"`));
});
