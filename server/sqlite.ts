/**
 * Propósito: Lê e grava os dados da Clara no SQLite por meio do Prisma Client.
 * Fluxo: No adaptador de persistência, implementa as portas assíncronas da aplicação.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient, Prisma } from './generated/prisma/client.js';
import type { Investment, InvestmentMovement, InvestmentValuation, Transaction } from '../shared/contracts.js';
import { ApplicationError, type Persistence } from './application.js';
import { migrateDatabase } from './migrate.js';
import type { CardExpenseStore, CardSource } from './card-expenses.js';
import { createBankStore, type BankStore } from './bank-store.js';

const transactionRelations = { category: true, cardLinks: { take: 1, select: { cardId: true, itemId: true } } } as const;
type TransactionWithCategory = Prisma.TransactionGetPayload<{ include: { category: true } }> & { cardLinks?: Array<{ cardId: string; itemId: string }> };
const publicUser = { id: true, name: true, email: true } as const;

/**
 * Traduz o modelo de persistência para o contrato compartilhado.
 * @param row Lançamento Prisma com sua categoria.
 * @returns Lançamento com centavos numéricos, dentro do limite garantido pelo banco.
 */
function toTransaction(row: TransactionWithCategory): Transaction {
  const bankItemId = row.bankItemId ?? row.cardLinks?.[0]?.itemId ?? null;
  return {
    id: row.id,
    movementType: row.movementType,
    amountCents: Number(row.amountCents),
    occurredOn: row.occurredOn,
    description: row.description,
    category: { id: row.category.id, name: row.category.name },
    ...(row.cardLinks?.length && { source: 'card' as const }),
    ...(bankItemId && { bankItemId }),
  };
}

/**
 * Identifica uma violação de unicidade relatada pelo Prisma.
 * @param error Falha capturada durante uma gravação.
 * @returns true para o código de restrição única.
 */
function isUniqueConflict(error: unknown) {
  return isPrismaError(error, 'P2002');
}

function isPrismaError(error: unknown, code: string) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

function toInvestment({ id, name, institution, kind, bankItemId }: Investment): Investment {
  return { id, name, institution, kind, ...(bankItemId && { bankItemId }) };
}

function toValuation({ id, valuedOn, amountCents }: Omit<InvestmentValuation, 'amountCents'> & { amountCents: bigint }): InvestmentValuation {
  return { id, valuedOn, amountCents: Number(amountCents) };
}

function toInvestmentMovement(
  { id, kind, occurredOn, amountCents, description }: Omit<InvestmentMovement, 'amountCents'> & { amountCents: bigint },
): InvestmentMovement {
  return { id, kind, occurredOn, amountCents: Number(amountCents), description };
}

const latestValuation = { orderBy: { valuedOn: 'desc' }, take: 1 } as const;

/**
 * Prepara o esquema e abre um cliente Prisma para o SQLite.
 * @param path Caminho do banco. :memory: cria um arquivo temporário removido ao fechar.
 * @returns Adaptador de persistência e operação para liberar a conexão.
 */
export async function openSqlite(path: string): Promise<Persistence & CardExpenseStore & { banks: BankStore; close(): Promise<void> }> {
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

  const periodTransactions = (userId: string, startDate: string, endDate: string, bankItemId?: string) => client.transaction.findMany({
    where: {
      userId,
      occurredOn: { gte: startDate, lte: endDate },
      ...(bankItemId && { OR: [{ bankItemId }, { cardLinks: { some: { itemId: bankItemId } } }] }),
    },
    orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }],
    include: transactionRelations,
  });

  function confirmedLink(database: Prisma.TransactionClient, source: CardSource) {
    const { userId, itemId, cardId, sourceKey, externalId } = source;
    return database.cardExpenseLink.findFirst({
      where: { userId, itemId, cardId, OR: [{ sourceKey }, { externalId }] },
      include: { transaction: { include: transactionRelations } },
    });
  }

  return {
    banks: createBankStore(client),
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
    async listCategories(userId) {
      const categories = await client.category.findMany({
        where: {
          deleted: false,
          OR: [
            { userId: null, hiddenBy: { none: { userId } } },
            { userId },
          ],
        },
        select: { id: true, name: true, kind: true, userId: true },
      });
      return categories
        .sort((a, b) => {
          const byOthers = Number(a.name === 'Outros') - Number(b.name === 'Outros');
          if (byOthers) return byOthers;
          return a.name.localeCompare(b.name, 'pt-BR');
        })
        .map(({ id, name, kind, userId: owner }) => ({ id, name, kind, ...(owner !== null && { custom: true }) }));
    },
    async findCategory(id, userId) {
      const category = await client.category.findFirst({
        where: {
          id,
          deleted: false,
          OR: [
            { userId: null, hiddenBy: { none: { userId } } },
            { userId },
          ],
        },
        select: { id: true, name: true, kind: true, userId: true },
      });
      if (!category) return undefined;
      return { id: category.id, name: category.name, kind: category.kind, ...(category.userId !== null && { custom: true }) };
    },
    async createCategory(userId, { name, kind }) {
      const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-BR');
      const target = normalize(name);
      return client.$transaction(async (db) => {
        const existing = await db.category.findMany({
          where: { kind, OR: [{ userId: null }, { userId }] },
          include: { hiddenBy: { where: { userId }, select: { categoryId: true } } },
        });
        const match = existing.find((row) => normalize(row.name) === target);
        if (match) {
          if (match.userId === null) {
            if (!match.hiddenBy.length) return undefined;
            await db.hiddenCategory.delete({ where: { userId_categoryId: { userId, categoryId: match.id } } });
            return { id: match.id, name: match.name, kind: match.kind };
          }
          if (!match.deleted) return undefined;
          const restored = await db.category.update({
            where: { id: match.id },
            data: { deleted: false, name },
            select: { id: true, name: true, kind: true },
          });
          return { ...restored, custom: true };
        }
        const created = await db.category.create({
          data: { id: randomUUID(), userId, name, kind, deleted: false },
          select: { id: true, name: true, kind: true },
        });
        return { ...created, custom: true };
      });
    },
    async deleteCategory(userId, id) {
      return client.$transaction(async (db) => {
        const category = await db.category.findUnique({ where: { id } });
        if (!category || category.deleted) return false;
        if (category.userId === null) {
          const alreadyHidden = await db.hiddenCategory.findUnique({
            where: { userId_categoryId: { userId, categoryId: id } },
          });
          if (alreadyHidden) return false;
          await db.hiddenCategory.create({ data: { userId, categoryId: id } });
          return true;
        }
        if (category.userId !== userId) return false;
        const used = await db.transaction.findFirst({ where: { categoryId: id }, select: { id: true } });
        if (used) {
          await db.category.update({ where: { id }, data: { deleted: true } });
        } else {
          await db.category.delete({ where: { id } });
        }
        return true;
      });
    },
    async findDefaultAccountId(userId) {
      const account = await client.account.findFirst({ where: { userId, isDefault: 1 }, select: { id: true } });
      return account?.id;
    },
    async hasBankConnection(userId, itemId) {
      return Boolean(await client.bankConnection.findFirst({ where: { userId, itemId }, select: { itemId: true } }));
    },
    async saveTransaction(userId, accountId, transaction, requestId) {
      try {
        const saved = await client.transaction.create({
          data: {
            id: transaction.id,
            userId,
            accountId,
            categoryId: transaction.category.id,
            bankItemId: transaction.bankItemId ?? null,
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
      return (await periodTransactions(userId, startDate, endDate)).map(toTransaction);
    },
    async readPeriodActivity(userId, { startDate, endDate }, bankItemId) {
      const [transactions, movements] = await client.$transaction([
        periodTransactions(userId, startDate, endDate, bankItemId),
        client.investmentMovement.findMany({
          where: {
            userId, deleted: false, occurredOn: { gte: startDate, lte: endDate },
            ...(bankItemId && { investment: { bankItemId } }),
          },
          select: { kind: true, amountCents: true },
        }),
      ]);
      return {
        transactions: transactions.map(toTransaction),
        investmentMovements: movements.map(({ kind, amountCents }) => ({ kind, amountCents: Number(amountCents) })),
      };
    },
    async cardLinks(userId, itemId, sources) {
      const cardIds = [...new Set(sources.map(({ cardId }) => cardId))];
      return cardIds.length ? client.cardExpenseLink.findMany({ where: { userId, itemId, cardId: { in: cardIds } } }) : [];
    },
    async cardExpenseCandidates({ source, amountCents }, startDate, endDate) {
      const rows = await client.transaction.findMany({
        where: {
          userId: source.userId, movementType: 'expense', amountCents: BigInt(amountCents),
          occurredOn: { gte: startDate, lte: endDate },
          cardLinks: { none: { OR: [{ itemId: { not: source.itemId } }, { cardId: { not: source.cardId } }] } },
        },
        orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }],
        include: transactionRelations,
      });
      return rows.map(toTransaction);
    },
    async confirmCardExpense({ source, amountCents, occurredOn, description }, choice) {
      const { userId, itemId, cardId } = source;
      const amount = BigInt(amountCents);
      function matched(row: TransactionWithCategory) {
        if ('transactionId' in choice ? row.id !== choice.transactionId : row.categoryId !== choice.categoryId) {
          throw new ApplicationError('request_conflict');
        }
        return toTransaction(row);
      }
      try {
        return await client.$transaction(async (db) => {
          const confirmed = await confirmedLink(db, source);
          if (confirmed) return matched(confirmed.transaction);
          let expense: TransactionWithCategory | null;
          if ('transactionId' in choice) {
            expense = await db.transaction.findFirst({
              where: {
                id: choice.transactionId, userId, movementType: 'expense', amountCents: amount,
                cardLinks: { none: { OR: [{ itemId: { not: itemId } }, { cardId: { not: cardId } }] } },
              },
              include: transactionRelations,
            });
            if (!expense) return undefined;
          } else {
            const category = await db.category.findFirst({
              where: {
                id: choice.categoryId,
                kind: 'expense',
                deleted: false,
                OR: [{ userId: null, hiddenBy: { none: { userId } } }, { userId }],
              },
            });
            if (!category) return undefined;
            const account = await db.account.findFirst({ where: { userId, isDefault: 1 }, select: { id: true } });
            if (!account) throw new ApplicationError('default_account_missing');
            expense = await db.transaction.create({
              data: {
                id: randomUUID(), userId, accountId: account.id, categoryId: category.id,
                bankItemId: itemId,
                movementType: 'expense', amountCents: amount, occurredOn, description: description || null,
              },
              include: transactionRelations,
            });
          }
          await db.cardExpenseLink.create({ data: { ...source, transactionId: expense.id } });
          return { ...toTransaction(expense), source: 'card' as const };
        });
      } catch (error) {
        if (!isUniqueConflict(error)) throw error;
        const confirmed = await confirmedLink(client, source);
        if (!confirmed) throw error;
        return matched(confirmed.transaction);
      }
    },
    async findInvestment(userId, id) {
      const investment = await client.investment.findUnique({ where: { userId_id: { userId, id } } });
      return investment ? toInvestment(investment) : undefined;
    },
    async listInvestments(userId, bankItemId) {
      const investments = await client.investment.findMany({
        where: { userId, ...(bankItemId && { bankItemId }) },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: { valuations: latestValuation },
      });
      return investments.map((investment) => ({
        ...toInvestment(investment),
        latestValuation: investment.valuations[0] ? toValuation(investment.valuations[0]) : null,
      }));
    },
    async getInvestmentHistory(userId, id) {
      const investment = await client.investment.findUnique({
        where: { userId_id: { userId, id } },
        include: {
          valuations: { orderBy: { valuedOn: 'desc' } },
          movements: { where: { deleted: false }, orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }] },
        },
      });
      if (!investment) return undefined;
      return {
        ...toInvestment(investment),
        movements: investment.movements.map(toInvestmentMovement),
        valuations: investment.valuations.map(toValuation),
      };
    },
    async saveInvestment(userId, investment, initialValuation) {
      const saved = await client.investment.create({
        data: {
          ...investment, userId,
          valuations: initialValuation && { create: { ...initialValuation, amountCents: BigInt(initialValuation.amountCents) } },
        },
        include: { valuations: latestValuation },
      });
      return { ...toInvestment(saved), latestValuation: saved.valuations[0] ? toValuation(saved.valuations[0]) : null };
    },
    async saveInvestmentMovement(userId, investmentId, accountId, movement, requestId, requestPayload) {
      const select = { id: true, requestPayload: true } as const;
      try {
        return await client.investmentMovement.create({
          data: { ...movement, userId, investmentId, accountId, requestId, requestPayload, amountCents: BigInt(movement.amountCents) },
          select,
        });
      } catch (error) {
        if (!isUniqueConflict(error)) throw error;
        const original = await client.investmentMovement.findUnique({
          where: { userId_requestId: { userId, requestId } }, select,
        });
        if (!original) throw error;
        return original;
      }
    },
    async updateInvestmentMovement(userId, investmentId, id, input) {
      try {
        const movement = await client.investmentMovement.update({
          where: { id, userId, investmentId, deleted: false },
          data: { ...input, amountCents: BigInt(input.amountCents), description: input.description || null },
        });
        return toInvestmentMovement(movement);
      } catch (error) {
        if (!isPrismaError(error, 'P2025')) throw error;
      }
    },
    async deleteInvestmentMovement(userId, investmentId, id) {
      const { count } = await client.investmentMovement.updateMany({
        where: { id, userId, investmentId, deleted: false }, data: { deleted: true },
      });
      return count > 0;
    },
    async saveInvestmentValuation(userId, investmentId, valuation) {
      try {
        return toValuation(await client.investmentValuation.create({
          data: { ...valuation, userId, investmentId, amountCents: BigInt(valuation.amountCents) },
        }));
      } catch (error) {
        if (isUniqueConflict(error)) throw new ApplicationError('valuation_date_conflict');
        throw error;
      }
    },
    async updateInvestmentValuation(userId, investmentId, id, input) {
      try {
        return toValuation(await client.investmentValuation.update({
          where: { id, userId, investmentId }, data: { ...input, amountCents: BigInt(input.amountCents) },
        }));
      } catch (error) {
        if (isUniqueConflict(error)) throw new ApplicationError('valuation_date_conflict');
        if (!isPrismaError(error, 'P2025')) throw error;
      }
    },
    async deleteInvestmentValuation(userId, investmentId, id) {
      const { count } = await client.investmentValuation.deleteMany({ where: { id, userId, investmentId } });
      return count > 0;
    },
  };
}
