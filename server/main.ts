/**
 * Propósito: Monta e inicia o servidor com os adaptadores configurados para o ambiente.
 * Fluxo: Na composição, conecta Express, os casos de uso, o adaptador Prisma e a autenticação.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { createApplication } from './application.js';
import { createHttpApp } from './http.js';
import { configuredBanks } from './configured-banks.js';
import { createAccessTokens, createPasswords } from './security.js';
import { openSqlite } from './sqlite.js';

if (existsSync('.env')) loadEnvFile();

const port = Number(process.env.PORT ?? 3000);
const appOrigin = new URL(process.env.APP_ORIGIN || `http://localhost:${port}`).origin;
const webDirectory = process.env.SERVE_WEB === 'false' ? undefined : resolve('web/dist');
if (webDirectory && !existsSync(resolve(webDirectory, 'index.html'))) {
  throw new Error('Execute npm run build antes de iniciar a aplicação compilada.');
}

const tokens = createAccessTokens(Buffer.from(process.env.JWT_SECRET ?? '', 'base64url'));
const passwords = await createPasswords();
const databasePath = process.env.DATABASE_PATH || 'data/clara.sqlite';
const db = await openSqlite(databasePath);
const app = createHttpApp(createApplication(db, passwords, tokens), {
  appOrigin, webDirectory, ...await configuredBanks(process.env, appOrigin, db),
});

const server = app.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`Clara pronta em ${appOrigin}`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => {
    void db.close().catch((error) => {
      console.error('Falha ao fechar o banco.', error);
      process.exitCode = 1;
    });
  }));
}
