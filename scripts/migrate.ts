/**
 * Propósito: Disponibiliza a atualização do esquema SQLite pelo terminal.
 * Fluxo: O comando db:migrate usa a mesma rotina de adoção do Prisma da inicialização do servidor.
 */

import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { migrateDatabase } from '../server/migrate.js';

if (existsSync('.env')) loadEnvFile();

await migrateDatabase(process.env.DATABASE_PATH || 'data/clara.sqlite');
console.log('Migrations Prisma em dia.');
