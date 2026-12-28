/**
 * Propósito: Adota o histórico antigo do SQLite e executa as migrations Prisma pendentes.
 * Fluxo: A composição chama este módulo antes de abrir o Prisma Client.
 */

import { execFile } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
const execute = promisify(execFile);
const baseline = new Map([[1, '001_initial'], [2, '002_income_categories']]);

/**
 * Inspeciona apenas a estrutura e os registros de migração de um SQLite local.
 * @param path Caminho absoluto do arquivo.
 * @returns Histórico legado, migrations Prisma concluídas e existência de tabelas.
 */
function readHistory(path: string) {
  if (!existsSync(path)) return { versions: [], applied: new Set<string>(), unresolved: new Set<string>(), hasTables: false, hasLegacy: false };
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    const hasLegacy = tables.some(({ name }) => name === 'schema_migrations');
    const versions = hasLegacy
      ? db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(({ version }) => Number(version))
      : [];
    const prismaHistory = tables.some(({ name }) => name === '_prisma_migrations');
    const applied = new Set<string>();
    const unresolved = new Set<string>();
    if (prismaHistory) {
      const rows = db.prepare('SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations').all();
      for (const row of rows) {
        if (row.rolled_back_at !== null) continue;
        const name = String(row.migration_name);
        if (row.finished_at !== null) applied.add(name);
        else unresolved.add(name);
      }
    }
    return { versions, applied, unresolved, hasTables: tables.length > 0, hasLegacy };
  } finally {
    db.close();
  }
}

/**
 * Confirma que um banco legado corresponde à estrutura conhecida antes de marcar migrations.
 * @param path Caminho do banco existente.
 * @returns Conclui a inspeção ou lança erro se a estrutura ou as referências divergirem.
 */
function validateLegacySchema(path: string) {
  const expected = new DatabaseSync(':memory:');
  try {
    expected.exec(readFileSync(new URL('../prisma/migrations/001_initial/migration.sql', import.meta.url), 'utf8'));
    const actual = new DatabaseSync(path, { readOnly: true });
    try {
      const projection = "SELECT name, type, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations' ORDER BY name";
      const expectedSchema = expected.prepare(projection).all();
      const actualSchema = actual.prepare(projection).all();
      if (JSON.stringify(actualSchema) !== JSON.stringify(expectedSchema) || actual.prepare('PRAGMA foreign_key_check').all().length) {
        throw new Error('A estrutura do banco legado diverge das migrations conhecidas. Revise o banco antes de adotar o Prisma.');
      }
    } finally {
      actual.close();
    }
  } finally {
    expected.close();
  }
}

/**
 * Executa o CLI Prisma com o mesmo arquivo que será aberto pela aplicação.
 * @param path Caminho absoluto do banco.
 * @param args Argumentos do subcomando Prisma.
 */
async function runPrisma(path: string, ...args: string[]) {
  await execute(process.execPath, [cli, ...args], {
    cwd: root,
    env: { ...process.env, DATABASE_PATH: path },
  });
}

/**
 * Transfere o histórico legado reconhecido e aplica as migrations pendentes.
 * @param databasePath Caminho do arquivo SQLite a migrar.
 * @throws {Error} Se o histórico não for reconhecido ou uma migration falhar.
 */
export async function migrateDatabase(databasePath: string) {
  if (databasePath === ':memory:') throw new Error('O Prisma Migrate precisa de um arquivo SQLite.');
  const path = resolve(databasePath);
  mkdirSync(dirname(path), { recursive: true });
  // O arquivo vazio permite ao Prisma aplicar o histórico inicial diretamente.
  closeSync(openSync(path, 'a'));
  const state = readHistory(path);

  if (state.hasLegacy && ![...baseline.values()].every((name) => state.applied.has(name))) {
    const versions = state.versions;
    if (!(versions.length === 1 || versions.length === 2) || versions.some((version, index) => version !== index + 1)) {
      throw new Error('Histórico de migrations legado desconhecido.');
    }
    const pending = versions.map((version) => baseline.get(version)!).filter((name) => !state.applied.has(name));
    if (pending.length) validateLegacySchema(path);
    for (const name of pending) {
      if (state.unresolved.has(name)) {
        throw new Error(`A migration Prisma ${name} tem uma execução inconclusiva.`);
      }
      try {
        await runPrisma(path, 'migrate', 'resolve', '--applied', name);
      } catch (error) {
        // Outra inicialização pode ter concluído a mesma adoção enquanto o CLI aguardava.
        if (!readHistory(path).applied.has(name)) throw error;
      }
    }
  } else if (state.hasTables && !state.hasLegacy && !state.applied.size && !state.unresolved.size) {
    throw new Error('O banco existente não possui um histórico de migrations reconhecido.');
  }

  await runPrisma(path, 'migrate', 'deploy');
}
