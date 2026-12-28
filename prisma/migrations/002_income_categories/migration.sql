-- Propósito: Complementa o catálogo fixo de entradas com as novas categorias.
-- Fluxo: O Prisma Migrate aplica a migration em bancos novos e existentes.

BEGIN IMMEDIATE;

INSERT INTO categories (id, name, kind) VALUES
  ('pix-recebido', 'Pix recebido', 'income'),
  ('aposentadoria', 'Aposentadoria', 'income'),
  ('ferias', 'Férias', 'income'),
  ('outros-entrada', 'Outros', 'income');

INSERT INTO schema_migrations VALUES (2);
COMMIT;
