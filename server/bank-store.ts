import { Prisma, type PrismaClient } from './generated/prisma/client.js';

type BankMetadata = {
  userId: string; itemId: string; institution: string; bankKey?: string | null; status: string;
  executionStatus: string | null; sandbox: boolean; updatedAt: Date;
};

export function createBankStore(db: PrismaClient) {
  return {
    async importConnection(data: BankMetadata & { legacy: boolean }) {
      try {
        return await db.bankConnection.upsert({
          where: { itemId: data.itemId }, create: data, update: {},
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
        return db.bankConnection.findUniqueOrThrow({ where: { itemId: data.itemId } });
      }
    },
    list(userId: string) {
      return db.bankConnection.findMany({
        where: { userId, lifecycle: { in: ['active', 'disconnecting'] } },
        orderBy: [{ institution: 'asc' }, { itemId: 'asc' }],
      });
    },
    find(userId: string, itemId: string) {
      return db.bankConnection.findFirst({ where: { userId, itemId } });
    },
    findItem(itemId: string) {
      return db.bankConnection.findUnique({ where: { itemId } });
    },
    createAttempt(data: { id: string; userId: string; targetItemId?: string; connectors: string; expiresAt: Date }) {
      return db.bankConnectAttempt.create({ data });
    },
    attempt(id: string) {
      return db.bankConnectAttempt.findUnique({ where: { id } });
    },
    async complete(attemptId: string, info: BankMetadata) {
      const { itemId, userId, sandbox, ...metadata } = info;
      return db.$transaction(async (tx) => {
        const existing = await tx.bankConnection.findUnique({ where: { itemId } });
        if (existing && (existing.userId !== userId || existing.lifecycle !== 'active')) return null;
        const { count } = await tx.bankConnectAttempt.updateMany({
          where: { id: attemptId, userId, OR: [{ itemId: null }, { itemId }] },
          data: { itemId },
        });
        if (!count) return null;
        return tx.bankConnection.upsert({
          where: { itemId },
          create: info,
          update: metadata,
        });
      });
    },
    async updateStatus(userId: string, itemId: string, data: {
      institution: string; status: string; executionStatus: string | null; updatedAt: Date;
    }) {
      await db.bankConnection.updateMany({ where: { userId, itemId, lifecycle: 'active' }, data });
    },
    async updateBankKey(userId: string, itemId: string, bankKey: string | null) {
      const { count } = await db.bankConnection.updateMany({
        where: { userId, itemId, lifecycle: { in: ['active', 'disconnecting'] } },
        data: { bankKey },
      });
      if (!count) return null;
      return db.bankConnection.findFirst({ where: { userId, itemId } });
    },
    async disconnecting(userId: string, itemId: string) {
      const { count } = await db.bankConnection.updateMany({
        where: { userId, itemId, lifecycle: { in: ['active', 'disconnecting'] } },
        data: { lifecycle: 'disconnecting' },
      });
      return count > 0;
    },
    async disconnected(userId: string, itemId: string) {
      await db.bankConnection.updateMany({ where: { userId, itemId }, data: { lifecycle: 'disconnected' } });
    },
  };
}

export type BankStore = ReturnType<typeof createBankStore>;
