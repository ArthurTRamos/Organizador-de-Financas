-- Repara bancos em que a migration 005 foi registrada sem criar os vínculos.
BEGIN IMMEDIATE;

-- CreateTable
CREATE TABLE IF NOT EXISTS "card_expense_links" (
    "user_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "card_id" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "transaction_id" TEXT NOT NULL,

    PRIMARY KEY ("user_id", "item_id", "card_id", "source_key"),
    CONSTRAINT "card_expense_links_user_id_transaction_id_fkey" FOREIGN KEY ("user_id", "transaction_id") REFERENCES "transactions" ("user_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "card_expense_links_user_id_transaction_id_idx" ON "card_expense_links"("user_id", "transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "card_expense_links_user_id_item_id_card_id_external_id_key" ON "card_expense_links"("user_id", "item_id", "card_id", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "transactions_user_id_id_key" ON "transactions"("user_id", "id");

COMMIT;

