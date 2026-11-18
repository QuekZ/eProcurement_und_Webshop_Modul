// Ankauf & Marktplatz: Kunden bieten eigene Spiele an. Der Shop kauft sie an oder gibt sie
// für den Marktplatz frei, wo andere Kunden direkt kaufen oder einen Preis vorschlagen.
exports.up = async (knex) => {
  await knex.schema.createTable('listings', (t) => {
    t.increments('id');
    t.integer('seller_id').references('users.id').notNullable();
    t.string('title').notNullable();
    t.integer('category_id').references('categories.id'); // Plattform
    t.enu('object_type', ['digital', 'semi_digital', 'physical']).notNullable();
    t.enu('condition', ['neu', 'wie_neu', 'gebraucht']).defaultTo('gebraucht');
    t.text('description');
    t.decimal('asking_price', 10, 2).notNullable(); // Wunschpreis des Verkäufers
    // angeboten → (gegenangebot ↔ angeboten) → angekauft | marktplatz → verkauft; abgelehnt / zurueckgezogen
    t.enu('status', ['angeboten', 'gegenangebot', 'angekauft', 'marktplatz', 'verkauft', 'abgelehnt', 'zurueckgezogen']).defaultTo('angeboten');
    t.decimal('shop_offer', 10, 2); // letztes Gegenangebot des Shops
    t.decimal('final_price', 10, 2);
    t.integer('buyer_id').references('users.id'); // Marktplatz-Käufer (leer bei Ankauf durch den Shop)
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('updated_at').defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('listing_images', (t) => {
    t.increments('id');
    t.integer('listing_id').references('listings.id').notNullable();
    t.string('file').notNullable();
    t.integer('sort').defaultTo(0);
  });

  // Verhandlung Verkäufer ↔ Shop
  await knex.schema.createTable('listing_messages', (t) => {
    t.increments('id');
    t.integer('listing_id').references('listings.id').notNullable();
    t.enu('author', ['verkaeufer', 'shop']).notNullable();
    t.decimal('price', 10, 2);
    t.text('message');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });

  // Preisvorschläge anderer Kunden auf dem Marktplatz
  await knex.schema.createTable('listing_bids', (t) => {
    t.increments('id');
    t.integer('listing_id').references('listings.id').notNullable();
    t.integer('user_id').references('users.id').notNullable();
    t.decimal('amount', 10, 2).notNullable();
    t.text('message');
    t.enu('status', ['offen', 'angenommen', 'abgelehnt']).defaultTo('offen');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });
};

exports.down = async (knex) => {
  for (const t of ['listing_bids', 'listing_messages', 'listing_images', 'listings']) await knex.schema.dropTableIfExists(t);
};
