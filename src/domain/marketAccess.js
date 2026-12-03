// ANFORDERUNG: Markt-Zutrittsregelung (strukturelle Ebene)
// "Implementierung von Schnittstellen für offene, beschränkte oder geschlossene Marktzugänge."
//
// Der Modus wird im Admin unter Einstellungen -> Marktzugang gewählt.
// evaluate() ist eine reine Funktion: Sie bekommt Modus + (optional) Kunde
// und liefert, was der Besucher darf. Die Middleware in src/middleware/marketAccess.js
// setzt das Ergebnis dann in den Routen durch.

const MODES = {
  open: {
    label: 'Offen',
    description: 'Jeder Besucher sieht Produkte und Preise und kann – auch als Gast – bestellen.',
  },
  restricted: {
    label: 'Beschränkt',
    description: 'Katalog öffentlich; Preise, Bestellung und Verhandlung nur für freigeschaltete Kundenkonten.',
  },
  closed: {
    label: 'Geschlossen',
    description: 'Gesamter Shop nur für freigeschaltete Kundenkonten sichtbar (z. B. B2B-Portal).',
  },
};

function evaluate(mode, customer) {
  const approved = Boolean(customer) && customer.status === 'approved';
  const loggedIn = Boolean(customer);

  if (mode === 'restricted') {
    return { mode, canBrowse: true, canSeePrices: approved, canBuy: approved, canNegotiate: approved, guestCheckout: false };
  }
  if (mode === 'closed') {
    return { mode, canBrowse: approved, canSeePrices: approved, canBuy: approved, canNegotiate: approved, guestCheckout: false };
  }
  return { mode: 'open', canBrowse: true, canSeePrices: true, canBuy: true, canNegotiate: loggedIn, guestCheckout: true };
}

// Neue Registrierungen: im offenen Markt sofort freigeschaltet,
// sonst muss das Backoffice den Kunden prüfen und freigeben.
const initialCustomerStatus = (mode) => (mode === 'open' ? 'approved' : 'pending');

module.exports = { MODES, evaluate, initialCustomerStatus };
