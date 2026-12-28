-- Propósito: Alinha os tipos e nomes dos índices ao Prisma, mantendo as garantias de integridade.
-- Fluxo: O Prisma Migrate converte bases legadas e novas para o esquema usado pelo cliente.

PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

CREATE TABLE new_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL
) STRICT;

CREATE TABLE new_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES new_users(id),
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1))
) STRICT;

CREATE TABLE new_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income'))
) STRICT;

-- SQLite STRICT aceita INTEGER, mas não aceita a declaração BIGINT usada pelo Prisma.
-- Os CHECKs de tipo conservam o comportamento das tabelas STRICT após a conversão.
CREATE TABLE new_transactions (
  id TEXT NOT NULL PRIMARY KEY CHECK (typeof(id) = 'text'),
  user_id TEXT NOT NULL CHECK (typeof(user_id) = 'text'),
  account_id TEXT NOT NULL CHECK (typeof(account_id) = 'text'),
  category_id TEXT NOT NULL CHECK (typeof(category_id) = 'text'),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('expense', 'income')),
  amount_cents BIGINT NOT NULL CHECK (typeof(amount_cents) = 'integer' AND amount_cents BETWEEN 1 AND 99999999999999),
  occurred_on TEXT NOT NULL CHECK (typeof(occurred_on) = 'text'),
  description TEXT CHECK (description IS NULL OR typeof(description) = 'text'),
  request_id TEXT CHECK (request_id IS NULL OR typeof(request_id) = 'text'),
  CONSTRAINT transactions_user_id_account_id_fkey
    FOREIGN KEY (user_id, account_id) REFERENCES new_accounts (user_id, id),
  CONSTRAINT transactions_category_id_movement_type_fkey
    FOREIGN KEY (category_id, movement_type) REFERENCES new_categories (id, kind)
);

CREATE TABLE new_sessions (
  id TEXT NOT NULL PRIMARY KEY CHECK (typeof(id) = 'text'),
  user_id TEXT NOT NULL CHECK (typeof(user_id) = 'text'),
  expires_at BIGINT NOT NULL CHECK (typeof(expires_at) = 'integer'),
  CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES new_users(id) ON DELETE CASCADE
);

INSERT INTO new_users (id, name, email, password_hash)
SELECT id, name, email, password_hash FROM users;

INSERT INTO new_accounts (id, user_id, name, is_default)
SELECT id, user_id, name, is_default FROM accounts;

INSERT INTO new_categories (id, name, kind)
SELECT id, name, kind FROM categories;

INSERT INTO new_transactions (id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on, description, request_id)
SELECT id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on, description, request_id FROM transactions;

INSERT INTO new_sessions (id, user_id, expires_at)
SELECT id, user_id, expires_at FROM sessions;

DROP TABLE transactions;
DROP TABLE sessions;
DROP TABLE accounts;
DROP TABLE categories;
DROP TABLE users;

ALTER TABLE new_users RENAME TO users;
ALTER TABLE new_accounts RENAME TO accounts;
ALTER TABLE new_categories RENAME TO categories;
ALTER TABLE new_transactions RENAME TO transactions;
ALTER TABLE new_sessions RENAME TO sessions;

CREATE UNIQUE INDEX users_email_key ON users (email);
CREATE UNIQUE INDEX accounts_user_id_id_key ON accounts (user_id, id);
CREATE UNIQUE INDEX accounts_default_per_user ON accounts (user_id) WHERE is_default = 1;
CREATE UNIQUE INDEX categories_id_kind_key ON categories (id, kind);
CREATE UNIQUE INDEX transactions_user_id_request_id_key ON transactions (user_id, request_id);
CREATE INDEX transactions_by_owner_and_date ON transactions (user_id, occurred_on DESC, id DESC);
CREATE INDEX sessions_by_expiration ON sessions (expires_at);

-- Uma inconsistência nas referências aborta a migration antes do COMMIT.
CREATE TEMP TABLE migration_integrity_check (ok INTEGER CHECK (ok = 1));
INSERT INTO migration_integrity_check SELECT NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check);
DROP TABLE migration_integrity_check;

COMMIT;
PRAGMA foreign_keys = ON;
