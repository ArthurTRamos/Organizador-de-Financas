-- Propósito: Complementa o catálogo fixo de entradas com as novas categorias.
-- Fluxo: Na integração, reproduz o segundo passo do histórico anterior ao Prisma.

INSERT INTO categories (id, name, kind) VALUES
  ('pix-recebido', 'Pix recebido', 'income'),
  ('aposentadoria', 'Aposentadoria', 'income'),
  ('ferias', 'Férias', 'income'),
  ('outros-entrada', 'Outros', 'income');
