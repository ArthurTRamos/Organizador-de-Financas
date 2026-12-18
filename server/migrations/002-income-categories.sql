-- Propósito: Complementa o catálogo fixo de entradas com as novas categorias.
-- Fluxo: O adaptador SQLite aplica a migration em bancos novos e existentes.

INSERT INTO categories (id, name, kind) VALUES
  ('pix-recebido', 'Pix recebido', 'income'),
  ('aposentadoria', 'Aposentadoria', 'income'),
  ('ferias', 'Férias', 'income'),
  ('outros-entrada', 'Outros', 'income');
