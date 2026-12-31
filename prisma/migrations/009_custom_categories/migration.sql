-- Propósito: Permite categorias personalizadas por usuário e ocultação/exclusão de categorias existentes.
-- Fluxo: Categorias globais têm user_id nulo; ocultações por usuário ficam em hidden_categories.

BEGIN IMMEDIATE;

ALTER TABLE "categories" ADD COLUMN "user_id" TEXT REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "categories" ADD COLUMN "deleted" INTEGER NOT NULL DEFAULT 0 CHECK ("deleted" IN (0, 1));
CREATE INDEX "categories_user_id_kind_idx" ON "categories"("user_id", "kind");

CREATE TABLE "hidden_categories" (
  "user_id" TEXT NOT NULL,
  "category_id" TEXT NOT NULL,
  PRIMARY KEY ("user_id", "category_id"),
  CONSTRAINT "hidden_categories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "hidden_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

COMMIT;
