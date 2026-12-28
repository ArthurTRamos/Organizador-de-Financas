-- Propósito: Cria o esquema inicial e insere o catálogo fixo de categorias.
-- Fluxo: O Prisma Migrate cria a estrutura inicial do banco SQLite.

BEGIN IMMEDIATE;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL
) STRICT;

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  UNIQUE (user_id, id)
) STRICT;

CREATE UNIQUE INDEX accounts_default_per_user ON accounts (user_id) WHERE is_default = 1;

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
  UNIQUE (id, kind)
) STRICT;

INSERT INTO categories (id, name, kind) VALUES
  ('transporte', 'Transporte', 'expense'),
  ('moradia', 'Moradia', 'expense'),
  ('alimentacao', 'Alimentação', 'expense'),
  ('energia', 'Energia', 'expense'),
  ('agua', 'Água', 'expense'),
  ('lazer', 'Lazer', 'expense'),
  ('outros', 'Outros', 'expense'),
  ('salario', 'Salário', 'income');

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('expense', 'income')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents BETWEEN 1 AND 99999999999999),
  occurred_on TEXT NOT NULL,
  description TEXT,
  request_id TEXT,
  UNIQUE (user_id, request_id),
  FOREIGN KEY (user_id, account_id) REFERENCES accounts (user_id, id),
  FOREIGN KEY (category_id, movement_type) REFERENCES categories (id, kind)
) STRICT;

CREATE INDEX transactions_by_owner_and_date ON transactions (user_id, occurred_on DESC, id DESC);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX sessions_by_expiration ON sessions (expires_at);

-- O histórico anterior à adoção do Prisma é preservado para a transição.
CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY) STRICT;
INSERT INTO schema_migrations VALUES (1);
COMMIT;
