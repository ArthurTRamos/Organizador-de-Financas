import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { resolveBankDisplay } from '../shared/banks.js';
import type { BankConnection, BankConnectSession } from '../shared/open-finance.js';
import type { BankStore } from './bank-store.js';
import { OpenFinanceError } from './open-finance.js';
import { PluggyCheckError, type PluggyClient, type PluggyItem } from './pluggy.js';

const lifetime = 30 * 60_000;
const uid = z.uuid();
const webhookEvent = z.object({ clientId: z.string(), event: z.string(), itemId: uid });
type ConnectionRow = NonNullable<Awaited<ReturnType<BankStore['find']>>>;

function unavailable() {
  return new OpenFinanceError(404, 'banks_unavailable', 'Conexão bancária indisponível.');
}

function publicBank(row: ConnectionRow): BankConnection {
  const { itemId, institution, status, executionStatus, sandbox, legacy, updatedAt, lifecycle } = row;
  const resolved = resolveBankDisplay(institution, row.bankKey);
  return {
    itemId, institution, bankKey: resolved.bankKey, displayName: resolved.displayName,
    status, executionStatus, sandbox, legacy, updatedAt: updatedAt.toISOString(),
    lifecycle: lifecycle === 'disconnecting' ? 'disconnecting' : 'active',
  };
}

function itemMetadata(item: PluggyItem, fallback: Date) {
  const updatedAt = item.updatedAt && Number.isFinite(Date.parse(item.updatedAt)) ? new Date(item.updatedAt) : fallback;
  return { institution: item.connector.name, status: item.status, executionStatus: item.executionStatus ?? null, updatedAt };
}

// A assinatura da Pluggy cobre o timestamp seguido do corpo bruto.
export function verifyPluggySignature(body: Buffer, header: string, secret: string, now: number) {
  const fields = header.split(',').map((field) => field.trim());
  const timestamps = fields.filter((field) => /^t=\d{1,12}$/.test(field));
  if (timestamps.length !== 1) return false;
  const timestamp = timestamps[0].slice(2);
  if (Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', secret).update(timestamp + '.').update(body).digest();
  return fields.filter((field) => /^v1=[a-f0-9]{64}$/i.test(field)).some(
    (field) => timingSafeEqual(expected, Buffer.from(field.slice(3), 'hex')),
  );
}

export function createBankConnections(client: PluggyClient, store: BankStore, options: {
  ownerId: string; clientId: string; includeSandbox: boolean; oauthOrigin?: string; webhookSecret?: string;
}, clock = () => new Date()) {
  const { ownerId, clientId, includeSandbox, oauthOrigin, webhookSecret } = options;
  const statusChecks = new Map<string, number>();
  const revisions = new Map<string, number>();

  function authorize(userId: string) {
    if (userId !== ownerId) throw unavailable();
  }

  function invalidate(itemId: string) {
    revisions.set(itemId, (revisions.get(itemId) ?? 0) + 1);
  }

  function checkImportAccess(userId: string, bank: ConnectionRow) {
    if (bank.userId !== userId) throw unavailable();
    if (bank.lifecycle !== 'active') {
      throw new OpenFinanceError(409, 'bank_disconnected', 'Este Item foi desconectado. Para renovar o acesso, conecte o banco novamente.');
    }
    if (bank.sandbox && !includeSandbox) {
      throw new OpenFinanceError(422, 'sandbox_disabled', 'Habilite o sandbox para importar conexões de teste.');
    }
  }

  async function prepareImport(userId: string, itemId: string): Promise<ConnectionRow> {
    authorize(userId);
    const known = await store.findItem(itemId);
    if (known) {
      checkImportAccess(userId, known);
      return known;
    }

    let item: PluggyItem;
    try {
      item = await client.forItem(itemId).item();
    } catch (error) {
      if (error instanceof PluggyCheckError && (error.status === 403 || error.status === 404)) throw unavailable();
      throw error;
    }
    if (item.id !== itemId || (item.clientId && item.clientId !== clientId)) throw unavailable();
    const reference = item.clientUserId;
    if (reference && reference !== userId) {
      const attempt = uid.safeParse(reference).success ? await store.attempt(reference) : null;
      if (!attempt || attempt.userId !== userId || (attempt.itemId && attempt.itemId !== itemId) ||
        (attempt.targetItemId && attempt.targetItemId !== itemId)) throw unavailable();
    }
    const connector = item.connector;
    let sandbox = connector.isSandbox;
    let openFinance = connector.isOpenFinance;
    if (sandbox == null || openFinance == null) {
      if (connector.id == null) throw unavailable();
      const details = await client.connector(connector.id);
      if (details.id !== connector.id) throw unavailable();
      ({ isSandbox: sandbox, isOpenFinance: openFinance } = details);
    }
    const candidate = {
      userId, itemId, ...itemMetadata(item, clock()), bankKey: null,
      sandbox, legacy: !openFinance, lifecycle: 'active',
    };
    checkImportAccess(userId, candidate);
    return candidate;
  }

  async function complete(userId: string, attemptId: string, itemId: string, verifiedItem?: PluggyItem) {
    const attempt = await store.attempt(attemptId);
    if (!attempt || attempt.userId !== userId || (attempt.itemId && attempt.itemId !== itemId) ||
      (attempt.targetItemId && attempt.targetItemId !== itemId)) throw unavailable();
    const known = await store.find(userId, itemId);
    if (known && known.lifecycle !== 'active') throw unavailable();
    const item = verifiedItem ?? await client.forItem(itemId).item();
    if (item.id !== itemId) throw unavailable();
    const now = clock();
    const targeted = Boolean(attempt.targetItemId);
    if (targeted) {
      if (!known || known.lifecycle !== 'active' || now > attempt.expiresAt && !attempt.itemId) throw unavailable();
    } else {
      const createdAt = Date.parse(item.createdAt ?? '');
      const permitted: Array<{ id: number; sandbox: boolean }> = JSON.parse(attempt.connectors);
      const connector = permitted.find((row) => row.id === item.connector.id);
      if (item.clientUserId !== attemptId || !connector || item.connector.isOpenFinance !== true ||
        item.connector.country !== 'BR' || !Number.isFinite(createdAt) ||
        createdAt < attempt.expiresAt.getTime() - lifetime - 30_000 || createdAt > attempt.expiresAt.getTime()) throw unavailable();
      if (item.connector.isSandbox != null && item.connector.isSandbox !== connector.sandbox) throw unavailable();
      if (connector.sandbox && !includeSandbox) throw unavailable();
    }
    const permitted: Array<{ id: number; sandbox: boolean }> = JSON.parse(attempt.connectors);
    const stored = await store.complete(attemptId, {
      userId, itemId, ...itemMetadata(item, now),
      sandbox: known?.sandbox ?? permitted.find((row) => row.id === item.connector.id)?.sandbox ?? false,
    });
    if (!stored) throw unavailable();
    invalidate(itemId);
    return publicBank(stored);
  }

  return {
    authorize,
    revision: (itemId: string) => revisions.get(itemId) ?? 0,
    async active(userId: string) {
      authorize(userId);
      return (await store.list(userId)).filter((row) => row.lifecycle === 'active' && (includeSandbox || !row.sandbox));
    },
    async list(userId: string) {
      authorize(userId);
      const rows = await store.list(userId);
      await Promise.allSettled(rows.map(async (row) => {
        const now = clock();
        if (row.lifecycle !== 'active' || (statusChecks.get(row.itemId) ?? 0) > now.getTime()) return;
        statusChecks.set(row.itemId, now.getTime() + 20_000);
        try {
          const item = await client.forItem(row.itemId).item();
          const metadata = itemMetadata(item, now);
          await store.updateStatus(userId, row.itemId, metadata);
          if (row.status !== metadata.status || row.updatedAt.getTime() !== metadata.updatedAt.getTime()) invalidate(row.itemId);
        } catch (error) {
          if (error instanceof PluggyCheckError && error.status === 404) {
            await store.updateStatus(userId, row.itemId, {
              institution: row.institution, status: 'OUTDATED', executionStatus: 'ITEM_UNAVAILABLE', updatedAt: row.updatedAt,
            });
            invalidate(row.itemId);
          }
        }
      }));
      return {
        connections: (await store.list(userId)).map(publicBank)
          .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR') || a.itemId.localeCompare(b.itemId)),
        includeSandbox,
      };
    },
    async previewImport(userId: string, itemId: string) {
      return publicBank(await prepareImport(userId, itemId));
    },
    async importConnection(userId: string, itemId: string, bankKey?: string | null) {
      const { lifecycle, ...candidate } = await prepareImport(userId, itemId);
      const stored = await store.importConnection({
        ...candidate,
        ...(bankKey !== undefined && { bankKey }),
      });
      checkImportAccess(userId, stored);
      if (bankKey !== undefined && stored.bankKey !== bankKey) {
        const updated = await store.updateBankKey(userId, itemId, bankKey);
        if (updated) {
          invalidate(itemId);
          return publicBank(updated);
        }
      }
      invalidate(itemId);
      return publicBank(stored);
    },
    async setBankKey(userId: string, itemId: string, bankKey: string | null) {
      authorize(userId);
      const updated = await store.updateBankKey(userId, itemId, bankKey);
      if (!updated) throw unavailable();
      invalidate(itemId);
      return publicBank(updated);
    },
    async start(userId: string, target?: string): Promise<BankConnectSession> {
      authorize(userId);
      const bank = target ? await store.find(userId, target) : undefined;
      if (target && (!bank || bank.lifecycle !== 'active' || (bank.sandbox && !includeSandbox))) throw unavailable();
      if (bank?.legacy) {
        throw new OpenFinanceError(422, 'legacy_bank', 'Renove a autorização no provedor de origem.');
      }
      const connectors = target ? [] : await client.connectors(includeSandbox);
      if (!target && !connectors.length) {
        throw new OpenFinanceError(409, 'no_connectors', 'A aplicação Pluggy não tem conectores de Open Finance habilitados para este ambiente.');
      }
      const id = randomUUID();
      await store.createAttempt({
        id, userId, targetItemId: target, connectors: JSON.stringify(connectors),
        expiresAt: new Date(clock().getTime() + lifetime),
      });
      const { accessToken } = await client.connectToken({
        clientUserId: id, avoidDuplicates: true,
        oauthRedirectUri: oauthOrigin && new URL('/bancos?conexao=' + id, oauthOrigin).href,
        ...(!target && { products: ['ACCOUNTS', 'CREDIT_CARDS', 'TRANSACTIONS', 'INVESTMENTS'] }),
      }, target);
      return { id, accessToken, connectorIds: connectors.map(({ id }) => id), includeSandbox, updateItem: target };
    },
    async confirm(userId: string, attemptId: string, itemId: string) {
      authorize(userId);
      return complete(userId, attemptId, itemId);
    },
    async resume(userId: string, attemptId: string) {
      authorize(userId);
      const attempt = await store.attempt(attemptId);
      if (!attempt || attempt.userId !== userId) throw unavailable();
      const itemId = attempt.itemId ?? attempt.targetItemId;
      if (!itemId) return { connection: null };
      const row = await store.find(userId, itemId);
      if (!row || row.lifecycle !== 'active') return { connection: null };
      const item = await client.forItem(itemId).item();
      const metadata = itemMetadata(item, clock());
      await store.updateStatus(userId, itemId, metadata);
      if (row.status !== metadata.status || row.updatedAt.getTime() !== metadata.updatedAt.getTime()) invalidate(itemId);
      return { connection: publicBank({ ...row, ...metadata }) };
    },
    async disconnect(userId: string, itemId: string) {
      authorize(userId);
      const bank = await store.find(userId, itemId);
      if (!bank) throw unavailable();
      if (bank.lifecycle === 'disconnected') return;
      if (!await store.disconnecting(userId, itemId)) return;
      invalidate(itemId);
      try {
        await client.deleteItem(itemId);
      } catch (error) {
        if (!(error instanceof PluggyCheckError && error.status === 404)) throw error;
      }
      await store.disconnected(userId, itemId);
    },
    async webhook(raw: Buffer, signature: string) {
      if (!webhookSecret || !verifyPluggySignature(raw, signature, webhookSecret, clock().getTime())) {
        throw new OpenFinanceError(401, 'invalid_pluggy_signature', 'Assinatura da Pluggy inválida.');
      }
      let payload: unknown;
      try { payload = JSON.parse(raw.toString('utf8')); } catch { return; }
      const parsed = webhookEvent.safeParse(payload);
      if (!parsed.success || parsed.data.clientId !== clientId || !parsed.data.event.startsWith('item/')) return;
      const { itemId, event } = parsed.data;
      const known = await store.find(ownerId, itemId);
      if (event === 'item/deleted') {
        if (known) {
          await store.disconnected(ownerId, itemId);
          invalidate(itemId);
        }
        return;
      }
      if (known && known.lifecycle !== 'active') return;
      const item = await client.forItem(itemId).item();
      if (item.id !== itemId) return;
      if (known) {
        const metadata = itemMetadata(item, clock());
        await store.updateStatus(ownerId, itemId, metadata);
        if (known.status !== metadata.status || known.updatedAt.getTime() !== metadata.updatedAt.getTime()) invalidate(itemId);
        return;
      }
      if (!item.clientUserId || !uid.safeParse(item.clientUserId).success) return;
      try {
        await complete(ownerId, item.clientUserId, itemId, item);
      } catch (error) {
        if (!(error instanceof OpenFinanceError && error.status === 404)) throw error;
      }
    },
  };
}

export type BankConnections = ReturnType<typeof createBankConnections>;
