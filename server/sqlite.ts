/**
 * Propósito: Lê e grava os dados da Clara no SQLite por meio do Prisma Client.
 * Fluxo: No adaptador de persistência, implementa as portas assíncronas da aplicação.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient, Prisma } from './generated/prisma/client.js';
import type { Transaction } from '../shared/contracts.js';
import type { Persistence } from './application.js';
import { migrateDatabase } from './migrate.js';

type TransactionWithCategory = Prisma.TransactionGetPayload<{ include: { category: true } }>;
const publicUser = { id: true, name: true, email: true } as const;

/**
 * Traduz o modelo de persistência para o contrato compartilhado.
 * @param row Lançamento Prisma com sua categoria.
 * @returns Lançamento com centavos numéricos, dentro do limite garantido pelo banco.
 */
function toTransaction(row: TransactionWithCategory): Transaction {
  return {
    id: row.id,
    movementType: row.movementType,
    amountCents: Number(row.amountCents),
    occurredOn: row.occurredOn,
    description: row.description,
    category: { id: row.category.id, name: row.category.name },
  };
}

/**
 * Identifica uma violação de unicidade relatada pelo Prisma.
 * @param error Falha capturada durante uma gravação.
 * @returns true para o código de restrição única.
 */
function isUniqueConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Prepara o esquema e abre um cliente Prisma para o SQLite.
 * @param path Caminho do banco. :memory: cria um arquivo temporário removido ao fechar.
 * @returns Adaptador de persistência e operação para liberar a conexão.
 */
export async function openSqlite(path: string): Promise<Persistence & { close(): Promise<void> }> {
  // O CLI de migrations usa outra conexão. Um arquivo temporário permite compartilhar a base efêmera.
  const temporary = path === ':memory:' ? mkdtempSync(join(tmpdir(), 'clara-db-')) : undefined;
  const databasePath = temporary ? join(temporary, 'test.sqlite') : resolve(path);
  const client = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: databasePath, timeout: 5000 }) });

  try {
    await migrateDatabase(databasePath);
    await client.$connect();
    await client.$executeRaw`PRAGMA foreign_keys = ON`;
    await client.$queryRaw`PRAGMA journal_mode = WAL`;
  } catch (error) {
    await client.$disconnect();
    if (temporary) rmSync(temporary, { recursive: true, force: true });
    throw error;
  }

  return {
    async close() {
      await client.$disconnect();
      if (temporary) rmSync(temporary, { recursive: true, force: true });
    },
    async createUserWithDefaultAccount(user, passwordHash, accountId) {
      try {
        await client.user.create({
          data: {
            ...user,
            passwordHash,
            accounts: { create: { id: accountId, name: 'Conta principal', isDefault: 1 } },
          },
        });
      } catch (error) {
        if (!isUniqueConflict(error) || !await client.user.findUnique({ where: { email: user.email } })) throw error;
        return false;
      }
      return true;
    },
    async findCredentials(email) {
      const row = await client.user.findUnique({ where: { email } });
      if (!row) return undefined;
      const { passwordHash, ...user } = row;
      return { user, passwordHash };
    },
    async createSession(id, userId, expiresAt, now) {
      await client.$transaction([
        client.session.deleteMany({ where: { expiresAt: { lte: BigInt(now) } } }),
        client.session.create({ data: { id, userId, expiresAt: BigInt(expiresAt) } }),
      ]);
    },
    async findSessionUser(id, userId, now) {
      const session = await client.session.findFirst({
        where: { id, userId, expiresAt: { gt: BigInt(now) } },
        select: { user: { select: publicUser } },
      });
      return session?.user;
    },
    async revokeSession(id, userId) {
      await client.session.deleteMany({ where: { id, userId } });
    },
    async listCategories() {
      const categories = await client.category.findMany();
      return categories.sort((a, b) => {
        const byOthers = Number(a.name === 'Outros') - Number(b.name === 'Outros');
        if (byOthers) return byOthers;
        return a.name.localeCompare(b.name, 'pt-BR');
      });
    },
    async findCategory(id) {
      return (await client.category.findUnique({ where: { id } })) ?? undefined;
    },
    async findDefaultAccountId(userId) {
      const account = await client.account.findFirst({ where: { userId, isDefault: 1 }, select: { id: true } });
      return account?.id;
    },
    async saveTransaction(userId, accountId, transaction, requestId) {
      try {
        const saved = await client.transaction.create({
          data: {
            id: transaction.id,
            userId,
            accountId,
            categoryId: transaction.category.id,
            movementType: transaction.movementType,
            amountCents: BigInt(transaction.amountCents),
            occurredOn: transaction.occurredOn,
            description: transaction.description,
            requestId,
          },
          include: { category: true },
        });
        return toTransaction(saved);
      } catch (error) {
        if (!requestId || !isUniqueConflict(error)) throw error;
        // A restrição única decide a corrida de reenvio. O caso de uso confere os dados originais.
        const existing = await client.transaction.findUnique({
          where: { userId_requestId: { userId, requestId } },
          include: { category: true },
        });
        if (!existing) throw error;
        return toTransaction(existing);
      }
    },
    async listTransactions(userId, { startDate, endDate }) {
      const rows = await client.transaction.findMany({
        where: { userId, occurredOn: { gte: startDate, lte: endDate } },
        orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }],
        include: { category: true },
      });
      return rows.map(toTransaction);
    },
  };
}
