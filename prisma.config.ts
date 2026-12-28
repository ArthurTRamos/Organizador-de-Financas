/**
 * Propósito: Conecta as ferramentas Prisma ao arquivo SQLite configurado na Clara.
 * Fluxo: O CLI usa o mesmo DATABASE_PATH do adaptador na geração, migração e inspeção.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { defineConfig } from 'prisma/config';

if (existsSync('.env')) loadEnvFile();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: `file:${resolve(process.env.DATABASE_PATH || 'data/clara.sqlite')}` },
});
