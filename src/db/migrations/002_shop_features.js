// Erweiterungen für den Spiele-Shop: Rabatte/Deals, Vorbestellungen, Gastbestellungen und Rabattcodes.
exports.up = async (knex) => {
  await knex.schema.alterTable('products', (t) => {
    t.decimal('list_price', 10, 2); // ursprünglicher Preis; liegt er über dem Preis, ist das Produkt ein Deal
    t.date('release_date'); // in der Zukunft = Vorbestellung
  });

  await knex.schema.alterTable('orders', (t) => {
    t.string('email'); // Kontakt für Gäste, Empfänger des Game-Codes
    t.string('customer_name');
    t.string('billing_address');
    t.string('discount_code');
    t.decimal('discount', 10, 2).defaultTo(0);
  });

  await knex.schema.createTable('discount_codes', (t) => {
    t.string('code').primary();
    t.integer('percent').notNullable();
    t.boolean('active').defaultTo(true);
    t.integer('uses').defaultTo(0);
    t.integer('max_uses'); // leer = unbegrenzt
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTableIfExists('discount_codes');
  await knex.schema.alterTable('orders', (t) => t.dropColumns('email', 'customer_name', 'billing_address', 'discount_code', 'discount'));
  await knex.schema.alterTable('products', (t) => t.dropColumns('list_price', 'release_date'));
};
