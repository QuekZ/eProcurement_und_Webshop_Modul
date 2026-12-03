// Shop-Einstellungen (Admin -> Einstellungen).
// SCHEMA beschreibt jede Einstellung; das Admin-Formular wird daraus automatisch gebaut.
// Neue Einstellung = neuen Eintrag in SCHEMA ergänzen, fertig (siehe docs/ANPASSEN.md).
const { all, run } = require('../db/database');
const { MODES } = require('./marketAccess');

const SCHEMA = [
  // --- Allgemein ---
  { key: 'shop_name', group: 'Allgemein', label: 'Shop-Name', type: 'text', default: 'Mein eShop' },
  { key: 'shop_tagline', group: 'Allgemein', label: 'Slogan', type: 'text', default: 'Digitale, semi-digitale und physische Güter aus einer Hand' },
  { key: 'currency', group: 'Allgemein', label: 'Währung (ISO-Code)', type: 'text', default: 'EUR' },
  { key: 'support_email', group: 'Allgemein', label: 'Support-E-Mail', type: 'text', default: 'support@shop.local' },

  // --- Markt-Zutrittsregelung ---
  {
    key: 'market_access_mode', group: 'Marktzugang', label: 'Marktzugang', type: 'select', default: 'open',
    options: Object.entries(MODES).map(([value, m]) => ({ value, label: `${m.label} – ${m.description}` })),
  },

  // --- Preise & Versand ---
  { key: 'tax_rate', group: 'Preise & Versand', label: 'MwSt.-Satz in %', type: 'number', default: '19', help: 'Alle Preise sind Bruttopreise (inkl. MwSt.).' },
  { key: 'shipping_flat_cents', group: 'Preise & Versand', label: 'Versandkosten pauschal', type: 'money', default: '495', help: 'Nur wenn der Warenkorb versandpflichtige (physische/semi-digitale) Artikel enthält.' },
  { key: 'free_shipping_threshold_cents', group: 'Preise & Versand', label: 'Versandkostenfrei ab', type: 'money', default: '5000', help: '0 = nie versandkostenfrei' },

  // --- Zahlung ---
  {
    key: 'payment_methods', group: 'Zahlung', label: 'Aktive Zahlungsarten', type: 'multiselect', default: 'prepayment,invoice,demo_card',
    options: [
      { value: 'prepayment', label: 'Vorkasse (Überweisung)' },
      { value: 'invoice', label: 'Kauf auf Rechnung (mit Bonitätsprüfung)' },
      { value: 'demo_card', label: 'Kreditkarte (Demo-Zahlungsdienstleister)' },
    ],
  },
  {
    key: 'invoice_allowed_ratings', group: 'Zahlung', label: 'Rechnungskauf erlaubt bei Bonität', type: 'multiselect', default: 'good',
    options: [{ value: 'good', label: 'gut' }, { value: 'medium', label: 'mittel' }],
  },
  { key: 'bank_details', group: 'Zahlung', label: 'Bankverbindung (für Vorkasse)', type: 'textarea', default: 'Mein eShop GmbH\nIBAN: DE00 0000 0000 0000 0000 00\nBIC: XXXXDEXXXXX' },

  // --- Verhandlung ---
  { key: 'negotiation_valid_days', group: 'Verhandlung', label: 'Gültigkeit angenommener Preisangebote (Tage)', type: 'number', default: '7' },

  // --- Schnittstellen (EDI) ---
  { key: 'edi_sender_id', group: 'Schnittstellen', label: 'EDI-Absenderkennung (eigene GLN)', type: 'text', default: '4000001000005' },
  { key: 'edi_receiver_id', group: 'Schnittstellen', label: 'EDI-Empfängerkennung (Logistikpartner-GLN)', type: 'text', default: '4000002000002' },
  { key: 'logistics_carrier', group: 'Schnittstellen', label: 'Standard-Versanddienstleister', type: 'text', default: 'DHL' },
  { key: 'api_key', group: 'Schnittstellen', label: 'API-Schlüssel für Partner-Schnittstellen', type: 'text', default: 'bitte-aendern', help: 'Wird im Header X-API-Key erwartet.' },

  // --- Rechtliches (Hard-Facts des Vertrags) ---
  { key: 'terms_version', group: 'Rechtliches', label: 'AGB-Version', type: 'text', default: '1.0', help: 'Bei Änderung der AGB hochzählen – die Version wird mit jeder Bestellung gespeichert.' },
  { key: 'terms_text', group: 'Rechtliches', label: 'AGB', type: 'textarea', default: 'Hier stehen Ihre Allgemeinen Geschäftsbedingungen.' },
  { key: 'withdrawal_text', group: 'Rechtliches', label: 'Widerrufsbelehrung', type: 'textarea', default: 'Hier steht Ihre Widerrufsbelehrung.' },
  { key: 'privacy_text', group: 'Rechtliches', label: 'Datenschutzerklärung', type: 'textarea', default: 'Hier steht Ihre Datenschutzerklärung.' },
  { key: 'imprint_text', group: 'Rechtliches', label: 'Impressum', type: 'textarea', default: 'Mein eShop GmbH\nMusterstraße 1\n12345 Musterstadt' },
];

let cache = null;

function load() {
  const values = Object.fromEntries(SCHEMA.map((s) => [s.key, s.default]));
  for (const row of all('SELECT key, value FROM settings')) values[row.key] = row.value;
  cache = values;
  return values;
}

const getAll = () => cache || load();
const get = (key) => getAll()[key];
const getInt = (key) => parseInt(get(key), 10) || 0;
const getNumber = (key) => Number(String(get(key)).replace(',', '.')) || 0;
const getList = (key) => String(get(key) || '').split(',').map((s) => s.trim()).filter(Boolean);

function save(values) {
  for (const [key, value] of Object.entries(values)) {
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
  }
  cache = null;
}

module.exports = { SCHEMA, getAll, get, getInt, getNumber, getList, save };
