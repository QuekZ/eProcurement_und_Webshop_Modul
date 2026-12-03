-- Datenbankschema des eShops.
-- Wird bei jedem Start ausgeführt (CREATE ... IF NOT EXISTS), ist also idempotent.
-- Die Kommentare verweisen auf die Anforderungen aus docs/ANFORDERUNGEN.md.

-- Shop-Einstellungen als Key/Value (Admin -> Einstellungen)
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Backoffice-Benutzer = "qualifiziertes Datenpflege-Personal" (Technische & organisatorische Kapazität)
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('admin', 'editor')),
  created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Kunden = Marktteilnehmer (Adressdaten, Bonitätsauskunft, Referenzen)
-- status steuert die Markt-Zutrittsregelung (pending/approved/blocked)
CREATE TABLE IF NOT EXISTS customers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  company        TEXT,
  first_name     TEXT NOT NULL,
  last_name      TEXT NOT NULL,
  street         TEXT,
  zip            TEXT,
  city           TEXT,
  country        TEXT DEFAULT 'DE',
  phone          TEXT,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'blocked')),
  credit_rating  TEXT NOT NULL DEFAULT 'unchecked' CHECK (credit_rating IN ('unchecked', 'good', 'medium', 'poor')),
  reference_info TEXT,
  created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  description TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

-- Anbieter/Hersteller = Marktpartner (gezielte Marktpartnersuche)
CREATE TABLE IF NOT EXISTS suppliers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  slug           TEXT NOT NULL UNIQUE,
  description    TEXT,
  city           TEXT,
  country        TEXT,
  website        TEXT,
  email          TEXT,
  certifications TEXT,
  rating         REAL,
  created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Produkte inkl. Produktinformationen (Spezifikationen, Verwendungszweck, Qualität, Preis)
-- object_type = Objekt-Klassifizierung (digital / semi_digital / physical)
CREATE TABLE IF NOT EXISTS products (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  sku               TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  slug              TEXT NOT NULL UNIQUE,
  short_description TEXT,
  description       TEXT,
  object_type       TEXT NOT NULL DEFAULT 'physical' CHECK (object_type IN ('digital', 'semi_digital', 'physical')),
  category_id       INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id       INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  price_cents       INTEGER NOT NULL DEFAULT 0,
  stock             INTEGER NOT NULL DEFAULT 0,
  weight_grams      INTEGER,
  specifications    TEXT NOT NULL DEFAULT '{}',
  intended_use      TEXT,
  quality           TEXT,
  delivery_days     INTEGER NOT NULL DEFAULT 3,
  download_file     TEXT,
  image             TEXT,
  negotiable        INTEGER NOT NULL DEFAULT 0,
  min_order_qty     INTEGER NOT NULL DEFAULT 1,
  active            INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Staffelpreise (Hard-Facts der Preisbildung)
CREATE TABLE IF NOT EXISTS price_tiers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  min_qty     INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  UNIQUE (product_id, min_qty)
);

-- Preisverhandlungen (Verhandlungs- & Abschlusslogik, Verhandlungsstatus)
CREATE TABLE IF NOT EXISTS negotiations (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id          INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  product_id           INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity             INTEGER NOT NULL,
  proposed_price_cents INTEGER NOT NULL,
  counter_price_cents  INTEGER,
  agreed_price_cents   INTEGER,
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'countered', 'accepted', 'rejected', 'ordered', 'expired')),
  customer_message     TEXT,
  admin_message        TEXT,
  valid_until          TEXT,
  created_at           TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Bestellungen = abgeschlossene Verträge (Kontraktüberwachung, Lieferstatus, Zahlungsstatus)
CREATE TABLE IF NOT EXISTS orders (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number        TEXT UNIQUE,
  customer_id         INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  email               TEXT NOT NULL,
  company             TEXT,
  first_name          TEXT NOT NULL,
  last_name           TEXT NOT NULL,
  street              TEXT,
  zip                 TEXT,
  city                TEXT,
  country             TEXT,
  subtotal_cents      INTEGER NOT NULL,
  shipping_cents      INTEGER NOT NULL,
  tax_cents           INTEGER NOT NULL,
  total_cents         INTEGER NOT NULL,
  refunded_cents      INTEGER NOT NULL DEFAULT 0, -- Erstattungen durch Stornierungen
  payment_method      TEXT NOT NULL,
  payment_status      TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
  payment_reference   TEXT,
  status              TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
  carrier             TEXT,
  tracking_number     TEXT,
  terms_version       TEXT NOT NULL,
  terms_accepted_at   TEXT NOT NULL,
  withdrawal_waived   INTEGER NOT NULL DEFAULT 0,
  contract_snapshot   TEXT NOT NULL,
  notes               TEXT,
  created_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id         INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       INTEGER REFERENCES products(id) ON DELETE SET NULL,
  sku              TEXT NOT NULL,
  name             TEXT NOT NULL,
  object_type      TEXT NOT NULL,
  quantity         INTEGER NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  price_source     TEXT NOT NULL DEFAULT 'base',
  negotiation_id   INTEGER REFERENCES negotiations(id) ON DELETE SET NULL,
  cancelled_qty    INTEGER NOT NULL DEFAULT 0, -- stornierte Menge (nur physische Güter)
  license_key      TEXT,
  download_token   TEXT UNIQUE
);

-- Ereignisprotokoll je Bestellung (Kontraktüberwachung / Audit-Trail)
CREATE TABLE IF NOT EXISTS order_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  message    TEXT NOT NULL,
  actor      TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Electronic Customer Care: Support-Tickets und FAQ
CREATE TABLE IF NOT EXISTS tickets (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id  INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL,
  order_number TEXT,
  subject      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  access_token TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id   INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL CHECK (author_type IN ('customer', 'staff')),
  author_name TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS faqs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  question   TEXT NOT NULL,
  answer     TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_supplier ON products(supplier_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_negotiations_customer ON negotiations(customer_id);
