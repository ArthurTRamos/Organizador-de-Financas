-- Propósito: Adiciona identificação do banco no catálogo e vínculo opcional de lançamentos/investimentos com a conexão de origem.
-- Fluxo: Preserva todas as restrições CHECK e chaves estrangeiras compostas existentes no SQLite.

PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

ALTER TABLE "bank_connections" ADD COLUMN "bank_key" TEXT;
CREATE UNIQUE INDEX "bank_connections_user_id_item_id_key" ON "bank_connections"("user_id", "item_id");

CREATE TABLE "new_transactions" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK (typeof("id") = 'text'),
  "user_id" TEXT NOT NULL CHECK (typeof("user_id") = 'text'),
  "account_id" TEXT NOT NULL CHECK (typeof("account_id") = 'text'),
  "category_id" TEXT NOT NULL CHECK (typeof("category_id") = 'text'),
  "bank_item_id" TEXT CHECK ("bank_item_id" IS NULL OR typeof("bank_item_id") = 'text'),
  "movement_type" TEXT NOT NULL CHECK ("movement_type" IN ('expense', 'income')),
  "amount_cents" BIGINT NOT NULL CHECK (typeof("amount_cents") = 'integer' AND "amount_cents" BETWEEN 1 AND 99999999999999),
  "occurred_on" TEXT NOT NULL CHECK (typeof("occurred_on") = 'text'),
  "description" TEXT CHECK ("description" IS NULL OR typeof("description") = 'text'),
  "request_id" TEXT CHECK ("request_id" IS NULL OR typeof("request_id") = 'text'),
  CONSTRAINT "transactions_user_id_account_id_fkey"
    FOREIGN KEY ("user_id", "account_id") REFERENCES "accounts" ("user_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT "transactions_category_id_movement_type_fkey"
    FOREIGN KEY ("category_id", "movement_type") REFERENCES "categories" ("id", "kind") ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT "transactions_user_id_bank_item_id_fkey"
    FOREIGN KEY ("user_id", "bank_item_id") REFERENCES "bank_connections" ("user_id", "item_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

INSERT INTO "new_transactions" (
  "id", "user_id", "account_id", "category_id", "bank_item_id", "movement_type", "amount_cents", "occurred_on", "description", "request_id"
)
SELECT
  t."id",
  t."user_id",
  t."account_id",
  t."category_id",
  (SELECT c."item_id"
   FROM "card_expense_links" c
   JOIN "bank_connections" b ON b."user_id" = c."user_id" AND b."item_id" = c."item_id"
   WHERE c."user_id" = t."user_id" AND c."transaction_id" = t."id"
   LIMIT 1),
  t."movement_type",
  t."amount_cents",
  t."occurred_on",
  t."description",
  t."request_id"
FROM "transactions" t;

DROP TABLE "transactions";
ALTER TABLE "new_transactions" RENAME TO "transactions";

CREATE UNIQUE INDEX "transactions_user_id_id_key" ON "transactions"("user_id", "id");
CREATE UNIQUE INDEX "transactions_user_id_request_id_key" ON "transactions"("user_id", "request_id");
CREATE INDEX "transactions_by_owner_and_date" ON "transactions"("user_id", "occurred_on" DESC, "id" DESC);
CREATE INDEX "transactions_by_owner_and_bank" ON "transactions"("user_id", "bank_item_id", "occurred_on" DESC, "id" DESC);

CREATE TABLE "new_investments" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "bank_item_id" TEXT,
  "name" TEXT NOT NULL,
  "institution" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  CONSTRAINT "investments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT "investments_user_id_bank_item_id_fkey" FOREIGN KEY ("user_id", "bank_item_id") REFERENCES "bank_connections" ("user_id", "item_id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

INSERT INTO "new_investments" ("id", "user_id", "bank_item_id", "name", "institution", "kind")
SELECT "id", "user_id", NULL, "name", "institution", "kind" FROM "investments";

DROP TABLE "investments";
ALTER TABLE "new_investments" RENAME TO "investments";

CREATE UNIQUE INDEX "investments_user_id_id_key" ON "investments"("user_id", "id");
CREATE INDEX "investments_user_id_bank_item_id_idx" ON "investments"("user_id", "bank_item_id");

CREATE TEMP TABLE migration_integrity_check (ok INTEGER CHECK (ok = 1));
INSERT INTO migration_integrity_check SELECT NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check);
DROP TABLE migration_integrity_check;

COMMIT;
PRAGMA foreign_keys = ON;
