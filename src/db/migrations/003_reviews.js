// Kundenbewertungen je Spiel (über alle Plattformen/Editionen hinweg, Schlüssel = SKU-Präfix).
exports.up = async (knex) => {
  await knex.schema.createTable('reviews', (t) => {
    t.increments('id');
    t.string('game_key').notNullable();
    t.integer('user_id').references('users.id').notNullable();
    t.integer('rating').notNullable(); // 1–10
    t.text('body');
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('updated_at').defaultTo(knex.fn.now());
    t.unique(['game_key', 'user_id']); // eine Bewertung pro Nutzer und Spiel
  });
};

exports.down = (knex) => knex.schema.dropTableIfExists('reviews');
