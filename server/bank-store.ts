import type { PrismaClient } from './generated/prisma/client.js';

export function createBankStore(db: PrismaClient) {
  return {
    async adoptLegacy(userId: string, itemId: string) {
      if (!await db.user.findUnique({ where: { id: userId }, select: { id: true } })) return;
      await db.bankConnection.upsert({
        where: { itemId },
        create: { itemId, userId, institution: 'MeuPluggy', status: 'UPDATED', legacy: true, updatedAt: new Date() },
        update: {},
      });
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
    createAttempt(data: { id: string; userId: string; targetItemId?: string; connectors: string; expiresAt: Date }) {
      return db.bankConnectAttempt.create({ data });
    },
    attempt(id: string) {
      return db.bankConnectAttempt.findUnique({ where: { id } });
    },
    async complete(attemptId: string, info: {
      userId: string; itemId: string; institution: string; status: string; executionStatus: string | null; sandbox: boolean; updatedAt: Date;
    }) {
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
