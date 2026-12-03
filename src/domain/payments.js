// ANFORDERUNG: Abwicklungs- & Supportsysteme -> "Zahlungsabwicklung"
//
// Jede Zahlungsart ist ein "Provider" mit derselben Schnittstelle:
//   isAvailable({ customer })  -> true/false (+ reason)
//   authorize(order, input)    -> { status: 'paid'|'pending'|'failed', reference, message }
// Einen echten Zahlungsdienstleister (Stripe, PayPal, Mollie …) bindet man an,
// indem man hier einen weiteren Provider ergänzt (siehe docs/ANPASSEN.md).
const settings = require('./settings');
const { randomToken } = require('../utils/format');

const PAYMENT_STATUS = { pending: 'Offen', paid: 'Bezahlt', failed: 'Fehlgeschlagen', refunded: 'Erstattet' };

// Luhn-Prüfsumme für Kartennummern
function luhnValid(number) {
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    let d = Number(number[i]);
    if (double) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    double = !double;
  }
  return number.length >= 12 && sum % 10 === 0;
}

const PROVIDERS = {
  prepayment: {
    label: 'Vorkasse (Überweisung)',
    description: 'Sie überweisen den Betrag, wir versenden nach Zahlungseingang.',
    isAvailable: () => ({ ok: true }),
    authorize: (order) => ({
      status: 'pending',
      reference: order.order_number,
      message: `Bitte überweisen Sie den Betrag mit dem Verwendungszweck ${order.order_number}.`,
    }),
  },

  // Rechnungskauf nur nach Bonitätsprüfung (Marktteilnehmer-Information "Bonitätsauskunft")
  invoice: {
    label: 'Kauf auf Rechnung',
    description: 'Zahlbar innerhalb von 14 Tagen. Nur für Kundenkonten mit geprüfter Bonität.',
    isAvailable: ({ customer }) => {
      if (!customer) return { ok: false, reason: 'Nur mit Kundenkonto verfügbar.' };
      if (!settings.getList('invoice_allowed_ratings').includes(customer.credit_rating)) {
        return { ok: false, reason: 'Bonitätsprüfung nicht ausreichend oder noch nicht erfolgt.' };
      }
      return { ok: true };
    },
    authorize: (order) => ({ status: 'pending', reference: `RE-${order.order_number}`, message: 'Sie erhalten die Rechnung mit der Lieferung. Zahlungsziel: 14 Tage.' }),
  },

  // Simulierter Zahlungsdienstleister (PSP) für Demos:
  //   4242 4242 4242 4242 -> Zahlung erfolgreich
  //   4000 0000 0000 0002 -> Zahlung abgelehnt
  demo_card: {
    label: 'Kreditkarte (Demo)',
    description: 'Testkarte 4242 4242 4242 4242 = erfolgreich, 4000 0000 0000 0002 = abgelehnt.',
    needsCard: true,
    isAvailable: () => ({ ok: true }),
    authorize: (order, input) => {
      const number = String(input.card_number || '').replace(/\D/g, '');
      if (!luhnValid(number)) return { status: 'failed', reference: null, message: 'Ungültige Kartennummer.' };
      if (number === '4000000000000002') return { status: 'failed', reference: null, message: 'Die Zahlung wurde von der Bank abgelehnt.' };
      return { status: 'paid', reference: `PSP-${randomToken(6).toUpperCase()}`, message: 'Zahlung erfolgreich autorisiert.' };
    },
  },
};

// Liste aller im Admin aktivierten Zahlungsarten inkl. Verfügbarkeit für diesen Kunden
function methodsFor(customer) {
  return settings.getList('payment_methods')
    .filter((key) => PROVIDERS[key])
    .map((key) => ({ key, ...PROVIDERS[key], availability: PROVIDERS[key].isAvailable({ customer }) }));
}

module.exports = { PROVIDERS, PAYMENT_STATUS, methodsFor, luhnValid };
