// ANFORDERUNG: Objekt-Klassifizierung (strukturelle Ebene)
// "Differenzierte Handhabung von digitalen, semi-digitalen und physischen Gütern im System."
//
// Jede Produktart hat Regeln, die überall im System abgefragt werden:
// - Warenkorb/Preise (pricing.js): Versandkosten nur bei requiresShipping
// - Bestellung (orders.js): Lagerbestand nur bei tracksStock, Lizenzschlüssel/Download-Links
// - Kasse (checkout): Verzicht auf Widerrufsrecht bei digitalen Inhalten (§ 356 Abs. 5 BGB)
// - EDI (edi.js): nur versandpflichtige Positionen gehen an den Logistikpartner
// - Stornierung (orders.cancelItem): einzelne Positionen nur bei cancellable stornierbar
//
// Neue Produktart? Hier eintragen und in schema.sql den CHECK-Constraint erweitern.

const OBJECT_TYPES = {
  digital: {
    label: 'Digital',
    icon: '💾',
    description: 'Rein digitales Gut (Software, E-Book, Lizenz). Auslieferung per Download, kein Versand, kein Lagerbestand.',
    requiresShipping: false,
    tracksStock: false,
    deliversDownload: true,
    generatesLicenseKey: true,
    withdrawalWaiverRequired: true,
    cancellable: false,
  },
  semi_digital: {
    label: 'Semi-digital',
    icon: '📀',
    description: 'Physischer Träger mit digitalem Inhalt (z. B. Software-Box, Gutscheinkarte mit Code). Versand + Aktivierungscode.',
    requiresShipping: true,
    tracksStock: true,
    deliversDownload: true,
    generatesLicenseKey: true,
    withdrawalWaiverRequired: false,
    cancellable: false,
  },
  physical: {
    label: 'Physisch',
    icon: '📦',
    description: 'Physisches Gut. Versand über den Logistikpartner, Lagerbestand wird geführt.',
    requiresShipping: true,
    tracksStock: true,
    deliversDownload: false,
    generatesLicenseKey: false,
    withdrawalWaiverRequired: false,
    cancellable: true,
  },
};

const getType = (key) => OBJECT_TYPES[key] || OBJECT_TYPES.physical;

module.exports = { OBJECT_TYPES, getType, TYPE_KEYS: Object.keys(OBJECT_TYPES) };
