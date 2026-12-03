// ANFORDERUNG: Verhandlungs- & Abschlusslogik -> "Unterstützung des Matchings von Präferenzen"
//
// Der Produktberater (/berater) fragt Präferenzen ab und bewertet jedes Produkt
// mit einem Punktwert von 0–100. Die Gewichte sind bewusst einfach gehalten
// und können in WEIGHTS angepasst werden.
const { parseSpecs } = require('./products');

const WEIGHTS = {
  keywords: 35, // Suchbegriffe kommen in Name/Beschreibung/Spezifikationen vor
  category: 20, // gewünschte Kategorie
  objectType: 15, // gewünschte Produktart (digital/semi-digital/physisch)
  budget: 15, // Preis liegt im Budget
  delivery: 10, // Lieferzeit wird eingehalten
  quality: 5, // gewünschte Qualitätsstufe
};

// prefs: { keywords, category_id, object_type, max_price_cents, max_delivery_days, quality }
function scoreProduct(product, prefs) {
  let score = 0;
  let possible = 0;
  const reasons = [];
  const misses = [];

  const words = String(prefs.keywords || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    possible += WEIGHTS.keywords;
    const haystack = [product.name, product.short_description, product.description, product.intended_use,
      Object.entries(parseSpecs(product.specifications)).flat().join(' ')].join(' ').toLowerCase();
    const hits = words.filter((w) => haystack.includes(w));
    score += WEIGHTS.keywords * (hits.length / words.length);
    if (hits.length) reasons.push(`passt zu: ${hits.join(', ')}`);
    else misses.push('keine Suchbegriffe gefunden');
  }

  if (prefs.category_id) {
    possible += WEIGHTS.category;
    if (Number(product.category_id) === Number(prefs.category_id)) { score += WEIGHTS.category; reasons.push('gewünschte Kategorie'); }
    else misses.push('andere Kategorie');
  }

  if (prefs.object_type) {
    possible += WEIGHTS.objectType;
    if (product.object_type === prefs.object_type) { score += WEIGHTS.objectType; reasons.push('gewünschte Produktart'); }
    else misses.push('andere Produktart');
  }

  if (prefs.max_price_cents) {
    possible += WEIGHTS.budget;
    if (product.price_cents <= prefs.max_price_cents) { score += WEIGHTS.budget; reasons.push('im Budget'); }
    else if (product.price_cents <= prefs.max_price_cents * 1.2) {
      score += WEIGHTS.budget / 2;
      misses.push(product.negotiable ? 'leicht über Budget – Preis verhandelbar' : 'leicht über Budget');
    } else misses.push('über Budget');
  }

  if (prefs.max_delivery_days) {
    possible += WEIGHTS.delivery;
    const days = product.object_type === 'digital' ? 0 : product.delivery_days;
    if (days <= prefs.max_delivery_days) { score += WEIGHTS.delivery; reasons.push(days === 0 ? 'sofort verfügbar' : `Lieferung in ${days} Tagen`); }
    else misses.push(`Lieferzeit ${days} Tage`);
  }

  if (prefs.quality) {
    possible += WEIGHTS.quality;
    if (String(product.quality || '').toLowerCase().includes(prefs.quality.toLowerCase())) { score += WEIGHTS.quality; reasons.push(`Qualität: ${product.quality}`); }
  }

  // Normieren auf 0–100, bezogen auf die tatsächlich angegebenen Präferenzen
  const percent = possible ? Math.round((score / possible) * 100) : 0;
  return { product, score: percent, reasons, misses };
}

function match(products, prefs, limit = 10) {
  return products
    .map((p) => scoreProduct(p, prefs))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

module.exports = { WEIGHTS, scoreProduct, match };
