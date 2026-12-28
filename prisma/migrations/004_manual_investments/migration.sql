BEGIN IMMEDIATE;

-- CreateTable
CREATE TABLE "investments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "institution" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    CONSTRAINT "investments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "investment_movements" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "investment_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('contribution', 'redemption')),
    "amount_cents" BIGINT NOT NULL CHECK (typeof("amount_cents") = 'integer' AND "amount_cents" BETWEEN 1 AND 99999999999999),
    "occurred_on" TEXT NOT NULL,
    "description" TEXT,
    "request_id" TEXT NOT NULL,
    "request_payload" TEXT NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false CHECK ("deleted" IN (0, 1)),
    CONSTRAINT "investment_movements_user_id_investment_id_fkey" FOREIGN KEY ("user_id", "investment_id") REFERENCES "investments" ("user_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "investment_movements_user_id_account_id_fkey" FOREIGN KEY ("user_id", "account_id") REFERENCES "accounts" ("user_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "investment_valuations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "investment_id" TEXT NOT NULL,
    "valued_on" TEXT NOT NULL,
    "amount_cents" BIGINT NOT NULL CHECK (typeof("amount_cents") = 'integer' AND "amount_cents" BETWEEN 0 AND 99999999999999),
    CONSTRAINT "investment_valuations_user_id_investment_id_fkey" FOREIGN KEY ("user_id", "investment_id") REFERENCES "investments" ("user_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateIndex
CREATE UNIQUE INDEX "investments_user_id_id_key" ON "investments"("user_id", "id");

-- CreateIndex
CREATE INDEX "investment_movements_user_id_deleted_occurred_on_idx" ON "investment_movements"("user_id", "deleted", "occurred_on");

-- CreateIndex
CREATE INDEX "investment_movements_user_id_investment_id_deleted_occurred_on_idx" ON "investment_movements"("user_id", "investment_id", "deleted", "occurred_on");

-- CreateIndex
CREATE UNIQUE INDEX "investment_movements_user_id_request_id_key" ON "investment_movements"("user_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "investment_valuations_user_id_investment_id_valued_on_key" ON "investment_valuations"("user_id", "investment_id", "valued_on");

COMMIT;

