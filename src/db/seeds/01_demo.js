const bcrypt = require('bcryptjs');

// Alles in einer Transaktion: ein abgebrochener Start hinterlässt keine halbe Datenbank.
exports.seed = (db) => db.transaction(async (knex) => {
  for (const t of ['listing_bids', 'listing_messages', 'listing_images', 'listings', 'reviews', 'edi_messages', 'ticket_messages', 'tickets', 'contracts', 'order_items', 'orders',
    'negotiation_messages', 'negotiations', 'products', 'categories', 'suppliers', 'invite_codes', 'discount_codes', 'users']) {
    await knex(t).del();
  }

  const hash = (pw) => bcrypt.hashSync(pw, 8);
  // Mehrzeiliges Insert setzt fehlende Spalten auf NULL statt auf den Spalten-Standard – daher Rolle/Freigabe explizit.
  await knex('users').insert([
    { id: 1, email: 'admin@shop.de', password_hash: hash('admin123'), name: 'Anna Admin', role: 'admin', access_level: 'closed', requested_level: 'closed', api_key: 'demo-admin-key' },
    { id: 2, email: 'pflege@shop.de', password_hash: hash('pflege123'), name: 'Daniel Datenpflege', role: 'datapfleger', access_level: 'closed', requested_level: 'closed' },
    { id: 3, email: 'kunde@mail.de', password_hash: hash('kunde123'), name: 'Paula Privat', address: 'Hauptstr. 1, 10115 Berlin', access_level: 'open', requested_level: 'open',
      preferences: JSON.stringify({ category_id: 1, object_type: 'digital', max_price: 80 }) },
    { id: 4, email: 'einkauf@mueller-gmbh.de', password_hash: hash('b2b123'), name: 'Bernd Beschaffung', company: 'Müller GmbH', vat_id: 'DE123456789',
      address: 'Industriestr. 5, 70173 Stuttgart', access_level: 'restricted', requested_level: 'restricted', api_key: 'demo-b2b-key',
      preferences: JSON.stringify({ category_id: 2, object_type: 'digital', max_price: 500 }) },
    { id: 5, email: 'partner@konsortium.de', password_hash: hash('partner123'), name: 'Clara Konsortium', company: 'Konsortium AG',
      address: 'Am Hafen 9, 20457 Hamburg', access_level: 'closed', requested_level: 'closed' },
    { id: 6, email: 'neu@start-up.de', password_hash: hash('neu123'), name: 'Nils Neukunde', company: 'Start-up UG', vat_id: 'DE987654321',
      address: 'Gründerweg 3, 80331 München', access_level: 'open', requested_level: 'restricted', approved: false },
  ].map((u) => ({ role: 'customer', approved: true, ...u })));

  await knex('invite_codes').insert([
    { code: 'KONSORTIUM-2026', access_level: 'closed' },
    { code: 'B2B-FAST-TRACK', access_level: 'restricted' },
  ]);

  await knex('discount_codes').insert([
    { code: 'WILLKOMMEN10', percent: 10 },
    { code: 'G4Y20', percent: 20, max_uses: 100 },
  ]);

  // Kategorien = Plattformen
  await knex('categories').insert([
    { id: 1, name: 'PC' },
    { id: 2, name: 'Xbox Series X|S' },
    { id: 3, name: 'PlayStation 5' },
  ]);

  // Marktpartner: echte Publisher-Namen, nur zu Demonstrationszwecken. Adressen, Kontakte und Bonitätsdaten sind erfunden.
  await knex('suppliers').insert([
    { id: 1, name: 'Blizzard Entertainment', street: 'Orkallee 1', city: 'Irvine', country: 'US', email: 'vertrieb@blizzard.example',
      credit_rating: 'AA', credit_score: 86, references_text: 'World of Peacecraft, LAN-Center', industries: 'MMORPG, Online-Spiele', certified: true },
    { id: 2, name: 'Valve Corporation', street: 'Dampfweg 2', city: 'Bellevue', country: 'US', email: 'sales@valve.example',
      credit_rating: 'AAA', credit_score: 94, references_text: 'Counter Baguette 2, E-Sport-Ligen', industries: 'Shooter, Plattformbetrieb', certified: true },
    { id: 3, name: 'Capcom Co., Ltd.', street: 'Monsterstraße 3', city: 'Osaka', country: 'JP', email: 'info@capcom.example',
      credit_rating: 'AA', credit_score: 84, references_text: 'Monster Grappler Wilds', industries: 'Action-RPG', certified: true },
    { id: 4, name: 'FromSoftware, Inc.', street: 'Zwischenland 4', city: 'Tokio', country: 'JP', email: 'kontakt@fromsoftware.example',
      credit_rating: 'A', credit_score: 78, references_text: 'Elden Squer', industries: 'Action-RPG', certified: true },
    { id: 5, name: 'Larian Studios', street: 'Drachenplatz 5', city: 'Gent', country: 'BE', email: 'hello@larian.example',
      credit_rating: 'A', credit_score: 76, references_text: 'Bulduck Gate 3', industries: 'Rollenspiele', certified: true },
    { id: 6, name: 'Rockstar Games', street: 'Sonnenboulevard 6', city: 'New York', country: 'US', email: 'press@rockstar.example',
      credit_rating: 'AAA', credit_score: 95, references_text: 'Grand Theft Pilot 6', industries: 'Open World, Action', certified: true },
    { id: 7, name: 'Electronic Arts', street: 'Schlachtfeld 7', city: 'Redwood City', country: 'US', email: 'b2b@ea.example',
      credit_rating: 'BBB', credit_score: 66, references_text: 'Battlekasten 6', industries: 'Shooter, Sport', certified: false },
    { id: 8, name: 'Activision', street: 'Agentenring 8', city: 'Santa Monica', country: 'US', email: 'sales@activision.example',
      credit_rating: 'A', credit_score: 72, references_text: 'Call of Beauty: White Ops 7', industries: 'Shooter', certified: true },
  ]);

  const p = (o) => ({ negotiable: false, stock: 100, quality: 'Standard', access_level: 'open', delivery_days: 3, weight_kg: 0, ...o, specs: JSON.stringify(o.specs || {}) });
  const PLATFORMS = { PC: 1, XB: 2, PS5: 3 };
  const PLATFORM_NAMES = { PC: 'PC', XB: 'Xbox Series X|S', PS5: 'PlayStation 5' };

  // Jedes Spiel je Plattform in drei Editionen: Game-Code (digital), Box mit Game-Code (semi_digital), Box mit CD (physical).
  const game = (key, name, supplier, platforms, prices, info) => platforms.flatMap((plat) => {
    // Rabatt: list_price = Preis vor dem Rabatt (info.off = Anteil, z. B. 0.3 = -30 %).
    const listPrice = (price) => (info.off ? Math.ceil(price / (1 - info.off)) - 0.01 : null);
    const base = { name, category_id: PLATFORMS[plat], supplier_id: supplier, usage_purpose: info.genre, release_date: info.release || null };
    const specs = { Plattform: PLATFORM_NAMES[plat], Genre: info.genre, USK: info.usk };
    return [
      p({ ...base, sku: `${key}-${plat}-D`, object_type: 'digital', price: prices[0], list_price: listPrice(prices[0]), stock: 9999,
        description: `${info.text} Game-Code ohne physische Box – erscheint sofort nach dem Kauf in Ihrem Konto. Keine Rückerstattung.`,
        specs: { ...specs, Lieferung: 'Game-Code sofort im Konto' } }),
      p({ ...base, sku: `${key}-${plat}-B`, object_type: 'semi_digital', price: prices[1], list_price: listPrice(prices[1]), stock: 200, weight_kg: 0.2,
        description: `${info.text} Box mit Game-Code-Karte (ohne CD) – wird per Post geliefert. Keine Rückerstattung.`,
        specs: { ...specs, Inhalt: 'Box + Game-Code-Karte' } }),
      p({ ...base, sku: `${key}-${plat}-CD`, object_type: 'physical', price: prices[2], list_price: listPrice(prices[2]), stock: 500, weight_kg: 0.3, quality: 'Premium',
        description: `${info.text} Box mit Datenträger – wird per Post geliefert. Rückerstattung möglich.`,
        specs: { ...specs, Inhalt: 'Box + CD/Blu-ray' } }),
    ];
  });

  const ALL = ['PC', 'XB', 'PS5'];
  // Relativ zum Zeitpunkt des Einspielens, damit die Vorbestellung in der Demo nicht abläuft.
  const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await knex('products').insert([
    ...game('GTA6', 'Grand Theft Pilot 6', 6, ['XB', 'PS5'], [79.99, 84.99, 89.99],
      { genre: 'Open World, Action', usk: '18', release: inDays(21), off: 0.08, text: 'Zurück in die Sonnenstadt – das neue Open-World-Abenteuer.' }),
    ...game('BF6', 'Battlekasten 6', 7, ALL, [69.99, 74.99, 79.99],
      { genre: 'Shooter', usk: '18', off: 0.2, text: 'Großangelegte Gefechte mit Fahrzeugen und zerstörbarer Umgebung.' }),
    ...game('BO7', 'Call of Beauty: White Ops 7', 8, ALL, [69.99, 74.99, 79.99],
      { genre: 'Shooter', usk: '18', off: 0.12, text: 'Kampagne, Multiplayer und Zombies.' }),
    ...game('MHW', 'Monster Grappler Wilds', 3, ALL, [69.99, 74.99, 79.99],
      { genre: 'Action-RPG, Koop', usk: '16', off: 0.35, text: 'Monsterjagd in einer offenen Welt – allein oder im Koop.' }),
    ...game('ELR', 'Elden Squer', 4, ALL, [39.99, 44.99, 49.99],
      { genre: 'Action-RPG', usk: '16', off: 0.45, text: 'Düsteres Open-World-Abenteuer.' }),
    ...game('BG3', 'Bulduck Gate 3', 5, ALL, [59.99, 64.99, 69.99],
      { genre: 'Rollenspiel', usk: '16', off: 0.25, text: 'Rundenbasiertes Rollenspiel mit großer Entscheidungsfreiheit.' }),
    ...game('WOW', 'World of Peacecraft', 1, ['PC'], [49.99, 54.99, 59.99],
      { genre: 'MMORPG', usk: '12', text: 'Die Erweiterung für das Online-Rollenspiel inkl. 30 Tage Spielzeit.' }),
    ...game('CS2', 'Counter Baguette 2', 2, ['PC'], [14.99, 19.99, 24.99],
      { genre: 'Taktik-Shooter', usk: '16', text: 'Prime-Status-Upgrade für den Team-Shooter mit Baguette-Bonus.' }),
    // Beschränkter Markt: Großkunden-Pakete (verhandelbar)
    p({ sku: 'CS2-LAN25', name: 'Counter Baguette 2 Prime – 25 Codes für LAN-Center', category_id: 1, supplier_id: 2, object_type: 'digital', price: 349, min_price: 299,
      negotiable: true, stock: 9999, quality: 'Premium', usage_purpose: 'LAN-Center, E-Sport-Vereine', access_level: 'restricted',
      description: '25 Prime-Codes als Paket für Großkunden. Codes sofort nach Kauf, keine Rückerstattung.', specs: { Plattform: 'PC', Codes: '25' } }),
    p({ sku: 'MHW-H20', name: 'Monster Grappler Wilds Box – Händlerpaket 20 Stück', category_id: 3, supplier_id: 3, object_type: 'semi_digital', price: 1299, min_price: 1100,
      negotiable: true, stock: 50, quality: 'Premium', weight_kg: 4, delivery_days: 5, usage_purpose: 'Wiederverkauf', access_level: 'restricted',
      description: '20 Boxen mit Game-Code-Karte für Händler. Keine Rückerstattung.', specs: { Plattform: 'PlayStation 5', Stück: '20' } }),
    // Geschlossener Markt: nur für Konsortialpartner
    p({ sku: 'WOW-CE', name: 'World of Peacecraft Collector’s Edition – Vorab-Kontingent', category_id: 1, supplier_id: 1, object_type: 'physical', price: 9900, min_price: 8500,
      negotiable: true, stock: 3, quality: 'Premium', weight_kg: 60, delivery_days: 30, usage_purpose: 'Exklusiver Vorabverkauf', access_level: 'closed',
      description: '50 Sammlereditionen mit Datenträger und Extras – nur für Konsortialpartner.', specs: { Plattform: 'PC', Stück: '50' } }),
  ]);

  await knex('tickets').insert({ id: 1, user_id: 3, subject: 'Wo finde ich meinen Spiel-Code?', category: 'Produktfrage', status: 'beantwortet' });
  await knex('ticket_messages').insert([
    { ticket_id: 1, author: 'kunde', body: 'Ich habe Monster Grappler Wilds als Game-Code gekauft, wo finde ich den Code?' },
    { ticket_id: 1, author: 'support', body: 'Den Code finden Sie unter „Mein Konto → Bestellungen“ direkt nach dem Kauf.' },
  ]);

  // Demo-Bewertungen (1–10) der Testkunden
  await knex('reviews').insert([
    { game_key: 'MHW', user_id: 3, rating: 9, body: 'Die Monster sind riesig und der Koop macht mit Freunden richtig Laune.' },
    { game_key: 'MHW', user_id: 4, rating: 8, body: 'Starkes Kampfsystem, der Einstieg dauert aber etwas.' },
    { game_key: 'ELR', user_id: 3, rating: 10, body: 'Schwer, aber fair. Die offene Welt ist wunderschön.' },
    { game_key: 'BG3', user_id: 5, rating: 10, body: 'So viele Entscheidungen – jeder Durchlauf ist anders.' },
    { game_key: 'BG3', user_id: 3, rating: 9, body: 'Tolle Story und Charaktere, mein Rollenspiel des Jahres.' },
    { game_key: 'BF6', user_id: 4, rating: 7, body: 'Große Schlachten, aber zum Start noch ein paar Bugs.' },
    { game_key: 'CS2', user_id: 4, rating: 8, body: 'Taktisch wie eh und je. Baguette-Bonus ist Pflicht.' },
    { game_key: 'BO7', user_id: 3, rating: 7, body: 'Kampagne kurz, Zombies-Modus top.' },
    { game_key: 'WOW', user_id: 5, rating: 8, body: 'Die neue Erweiterung bringt frischen Wind in die Fantasy-Welt.' },
  ]);
});
