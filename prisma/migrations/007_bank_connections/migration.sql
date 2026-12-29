BEGIN IMMEDIATE;

-- CreateTable
CREATE TABLE "bank_connections" (
    "item_id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "institution" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "execution_status" TEXT,
    "sandbox" BOOLEAN NOT NULL DEFAULT false,
    "legacy" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" DATETIME NOT NULL,
    "lifecycle" TEXT NOT NULL DEFAULT 'active',
    CONSTRAINT "bank_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "bank_connect_attempts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "item_id" TEXT,
    "target_item_id" TEXT,
    "connectors" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    CONSTRAINT "bank_connect_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateIndex
CREATE INDEX "bank_connections_user_id_lifecycle_idx" ON "bank_connections"("user_id", "lifecycle");

-- CreateIndex
CREATE INDEX "bank_connect_attempts_user_id_expires_at_idx" ON "bank_connect_attempts"("user_id", "expires_at");

COMMIT;

