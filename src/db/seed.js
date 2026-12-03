// Befüllt die Datenbank mit Demo-Daten.
//   npm run seed   -> nur wenn noch leer
//   npm run reset  -> Datenbank löschen und neu befüllen
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');

if (process.argv.includes('--reset')) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(config.DB_PATH + suffix, { force: true });
  console.log('Datenbank gelöscht.');
}

const { one, transaction } = require('./database');
const settings = require('../domain/settings');
const users = require('../domain/users');
const customers = require('../domain/customers');
const products = require('../domain/products');
const catalog = require('../domain/catalog');
const support = require('../domain/support');
const { randomToken } = require('../utils/format');

if (one('SELECT id FROM users LIMIT 1')) {
  console.log('Es sind bereits Daten vorhanden. Zum Zurücksetzen: npm run reset');
  process.exit(0);
}

transaction(() => {
  settings.save({ api_key: randomToken(16) });

  // Backoffice
  users.create({ email: 'admin@shop.local', name: 'Admin', password: 'admin1234', role: 'admin' });
  users.create({ email: 'pflege@shop.local', name: 'Daten Pfleger', password: 'pflege1234', role: 'editor' });

  // Kunden (Marktteilnehmer)
  const c1 = customers.register({ email: 'kunde@example.com', password: 'kunde1234', company: 'Muster AG', first_name: 'Erika', last_name: 'Musterfrau', street: 'Hauptstraße 5', zip: '10115', city: 'Berlin', country: 'DE', reference_info: 'Stammkunde seit 2024, Referenz: Beschaffungsabteilung Muster AG' }, 'approved');
  customers.adminUpdate(c1, { ...customers.getById(c1), credit_rating: 'good', status: 'approved', reference_info: 'Stammkunde seit 2024, Referenz: Beschaffungsabteilung Muster AG' });
  customers.register({ email: 'neu@example.com', password: 'kunde1234', first_name: 'Max', last_name: 'Neumann', street: 'Ringstraße 1', zip: '80331', city: 'München', country: 'DE' }, 'pending');

  // Kategorien
  const cat = {};
  [['Software', 'Lizenzen und Programme'], ['Elektronik', 'Hardware und Zubehör'], ['Büro & Arbeitsplatz', 'Ausstattung für Büro und Lager'],
    ['E-Learning', 'Kurse und digitale Lerninhalte'], ['Gutscheine', 'Geschenk- und Guthabenkarten']]
    .forEach(([name, description], i) => { cat[name] = catalog.saveCategory(null, { name, description, sort_order: i }); });

  // Anbieter / Marktpartner
  const sup = {};
  [
    { name: 'SoftWerk GmbH', city: 'Hamburg', country: 'DE', certifications: 'ISO 27001', rating: 4.7, description: 'Business-Software und Lizenzmanagement.', website: 'https://example.com/softwerk' },
    { name: 'TechParts AG', city: 'Zürich', country: 'CH', certifications: 'ISO 9001, CE', rating: 4.4, description: 'Elektronikkomponenten und IT-Zubehör.', website: 'https://example.com/techparts' },
    { name: 'Office Supply Co.', city: 'Wien', country: 'AT', certifications: 'FSC, Blauer Engel', rating: 4.1, description: 'Nachhaltiger Bürobedarf.', website: 'https://example.com/office' },
    { name: 'LernCampus', city: 'Köln', country: 'DE', certifications: 'AZAV', rating: 4.8, description: 'Online-Weiterbildungen für Einkauf und Logistik.', website: 'https://example.com/lerncampus' },
  ].forEach((s) => { sup[s.name] = catalog.saveSupplier(null, s); });

  // Download-Dateien für digitale Güter (Demo)
  const writeDownload = (name, text) => { fs.writeFileSync(path.join(config.DOWNLOAD_DIR, name), text); return name; };

  const items = [
    { sku: 'SW-ERP-01', name: 'ERP Starter Lizenz (1 Jahr)', object_type: 'digital', category: 'Software', supplier: 'SoftWerk GmbH', price: 49900, stock: 0, delivery_days: 0, quality: 'Premium', negotiable: true,
      short: 'Cloud-ERP für kleine Unternehmen – Einkauf, Lager, Rechnungen.', intended_use: 'Digitalisierung von Beschaffungs- und Verkaufsprozessen in KMU',
      specs: { Laufzeit: '12 Monate', Benutzer: '5', Plattform: 'Web, Windows, macOS', Support: 'E-Mail, 24h' }, tiers: [[5, 44900], [10, 39900]],
      file: writeDownload('erp-starter-installer.txt', 'Demo-Download: ERP Starter Installer\n') },
    { sku: 'SW-SEC-02', name: 'Endpoint Security Suite', object_type: 'digital', category: 'Software', supplier: 'SoftWerk GmbH', price: 7990, stock: 0, delivery_days: 0, quality: 'Standard',
      short: 'Virenschutz und Firewall für bis zu 3 Geräte.', intended_use: 'Schutz von Arbeitsplatzrechnern',
      specs: { Geräte: '3', Laufzeit: '12 Monate', Plattform: 'Windows, macOS' }, tiers: [[10, 6990]],
      file: writeDownload('security-suite.txt', 'Demo-Download: Security Suite\n') },
    { sku: 'SW-BOX-03', name: 'Office Paket Box-Version', object_type: 'semi_digital', category: 'Software', supplier: 'SoftWerk GmbH', price: 12900, stock: 40, delivery_days: 2, quality: 'Standard',
      short: 'Software auf USB-Stick inkl. Aktivierungscode im Karton.', intended_use: 'Textverarbeitung, Tabellenkalkulation, Präsentationen',
      specs: { Medium: 'USB-Stick 16 GB', Lizenz: 'Dauerlizenz, 1 PC', Sprache: 'Deutsch' } },
    { sku: 'GS-50-01', name: 'Geschenkkarte 50 €', object_type: 'semi_digital', category: 'Gutscheine', supplier: null, price: 5000, stock: 200, delivery_days: 2, quality: 'Standard',
      short: 'Physische Karte mit digitalem Guthabencode.', intended_use: 'Mitarbeiterprämien, Kundengeschenke', specs: { Wert: '50 €', Gültigkeit: '3 Jahre' } },
    { sku: 'EL-MON-27', name: '27" Monitor QHD', object_type: 'physical', category: 'Elektronik', supplier: 'TechParts AG', price: 27900, stock: 25, delivery_days: 3, quality: 'Premium', negotiable: true, weight: 6200,
      short: 'Ergonomischer 27-Zoll-Monitor mit USB-C.', intended_use: 'Büroarbeitsplätze, Bildbearbeitung',
      specs: { Diagonale: '27 Zoll', Auflösung: '2560×1440', Anschlüsse: 'USB-C, HDMI, DP', Energieeffizienz: 'E' }, tiers: [[5, 26500], [20, 24900]] },
    { sku: 'EL-KB-01', name: 'Kabellose Tastatur', object_type: 'physical', category: 'Elektronik', supplier: 'TechParts AG', price: 3990, stock: 120, delivery_days: 2, quality: 'Standard', weight: 600,
      short: 'Flache Funktastatur mit deutschem Layout.', intended_use: 'Büroarbeitsplatz', specs: { Layout: 'QWERTZ', Verbindung: 'Bluetooth, 2,4 GHz', Akku: '6 Monate' }, tiers: [[10, 3490]] },
    { sku: 'EL-SCAN-01', name: 'Barcode-Scanner USB', object_type: 'physical', category: 'Elektronik', supplier: 'TechParts AG', price: 8900, stock: 3, delivery_days: 4, quality: 'Industrie', negotiable: true, weight: 300,
      short: 'Robuster Handscanner für EAN/GS1-Codes.', intended_use: 'Wareneingang, Lager, Inventur', specs: { Codes: 'EAN-13, GS1-128, QR', Schutzklasse: 'IP54', Kabel: 'USB, 2 m' }, min_qty: 2 },
    { sku: 'BU-PAP-A4', name: 'Recyclingpapier A4 (2.500 Blatt)', object_type: 'physical', category: 'Büro & Arbeitsplatz', supplier: 'Office Supply Co.', price: 2490, stock: 300, delivery_days: 2, quality: 'Blauer Engel', weight: 12500,
      short: '5 Pakete à 500 Blatt, 80 g/m².', intended_use: 'Drucker und Kopierer', specs: { Format: 'A4', Grammatur: '80 g/m²', Zertifikat: 'Blauer Engel, FSC' }, tiers: [[10, 2290], [50, 1990]] },
    { sku: 'BU-CHAIR-01', name: 'Ergonomischer Bürostuhl', object_type: 'physical', category: 'Büro & Arbeitsplatz', supplier: 'Office Supply Co.', price: 34900, stock: 12, delivery_days: 7, quality: 'Premium', negotiable: true, weight: 18000,
      short: 'Synchronmechanik, Lordosenstütze, 3D-Armlehnen.', intended_use: 'Dauerhafte Bildschirmarbeit', specs: { Belastbarkeit: '150 kg', Bezug: 'Stoff, schwarz', Norm: 'DIN EN 1335' } },
    { sku: 'EL-KURS-EP', name: 'Online-Kurs: eProcurement Grundlagen', object_type: 'digital', category: 'E-Learning', supplier: 'LernCampus', price: 19900, stock: 0, delivery_days: 0, quality: 'Zertifiziert',
      short: '8 Module zu elektronischer Beschaffung, Katalogen und EDI.', intended_use: 'Weiterbildung Einkauf und Logistik',
      specs: { Umfang: '12 Stunden', Format: 'Video + Quiz', Abschluss: 'Teilnahmezertifikat' }, file: writeDownload('kurs-eprocurement-zugang.txt', 'Demo-Download: Zugangsdaten Online-Kurs\n') },
    { sku: 'EL-EBOOK-EDI', name: 'E-Book: EDI & EDIFACT in der Praxis', object_type: 'digital', category: 'E-Learning', supplier: 'LernCampus', price: 2499, stock: 0, delivery_days: 0, quality: 'Standard',
      short: 'Praxisleitfaden mit Beispielnachrichten (ORDERS, DESADV, INVOIC).', intended_use: 'Selbststudium', specs: { Seiten: '180', Format: 'PDF' },
      file: writeDownload('ebook-edi-praxis.txt', 'Demo-Download: E-Book EDI & EDIFACT\n') },
  ];

  for (const p of items) {
    products.save(null, {
      sku: p.sku, name: p.name, short_description: p.short, description: `${p.short}\n\nEinsatzbereich: ${p.intended_use}.`,
      object_type: p.object_type, category_id: cat[p.category], supplier_id: p.supplier ? sup[p.supplier] : null,
      price_cents: p.price, stock: p.stock, weight_grams: p.weight || null, specifications: JSON.stringify(p.specs),
      intended_use: p.intended_use, quality: p.quality, delivery_days: p.delivery_days, download_file: p.file || null,
      negotiable: Boolean(p.negotiable), min_order_qty: p.min_qty || 1, active: true,
    }, (p.tiers || []).map(([min_qty, price_cents]) => ({ min_qty, price_cents })));
  }

  // FAQ
  [
    ['Wie lange dauert der Versand?', 'Physische und semi-digitale Artikel versenden wir über unseren Logistikpartner; die Lieferzeit steht auf jeder Produktseite. Digitale Artikel stehen nach Zahlungseingang sofort zum Download bereit.'],
    ['Kann ich über Preise verhandeln?', 'Ja, bei Produkten mit dem Hinweis „Preis verhandelbar“. Melden Sie sich an und senden Sie auf der Produktseite einen Preisvorschlag.'],
    ['Wie finde ich den Status meiner Bestellung?', 'Unter „Bestellstatus“ mit Bestellnummer und E-Mail-Adresse oder in Ihrem Kundenkonto.'],
    ['Welche Zahlungsarten gibt es?', 'Vorkasse, Kreditkarte und – nach erfolgreicher Bonitätsprüfung – Kauf auf Rechnung.'],
  ].forEach(([question, answer], i) => support.saveFaq(null, { question, answer, sort_order: i }));

  // Ein Beispiel-Ticket
  const ticket = support.createTicket({ customer: { id: c1 }, name: 'Erika Musterfrau', email: 'kunde@example.com', subject: 'Rechnung mit Kostenstelle?', message: 'Können Sie auf der Rechnung unsere Kostenstelle 4711 angeben?' });
  support.addMessage(ticket.id, 'staff', 'Admin', 'Selbstverständlich – bitte geben Sie die Kostenstelle bei der Bestellung im Feld „Anmerkungen“ an.');
});

console.log(`
Demo-Daten angelegt.
  Admin:        admin@shop.local  / admin1234   (Rolle: admin)
  Datenpflege:  pflege@shop.local / pflege1234  (Rolle: editor)
  Kunde:        kunde@example.com / kunde1234   (freigeschaltet, Bonität gut)
  Kunde:        neu@example.com   / kunde1234   (wartet auf Freischaltung)
API-Key:        ${settings.get('api_key')}
`);
