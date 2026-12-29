import { z } from 'zod';
import type { ConnectedResult } from '../shared/open-finance.js';
import type { DateRange } from '../shared/contracts.js';
import { createBankConnections, type BankConnections } from './bank-connections.js';
import type { BankStore } from './bank-store.js';
import type { CardExpenseStore } from './card-expenses.js';
import { createOpenFinance, OpenFinanceError, type OpenFinance } from './open-finance.js';
import { createPluggyClient, PluggyCheckError, type PluggyClient } from './pluggy.js';

type LinkedBank = Awaited<ReturnType<BankConnections['active']>>[number];

export function createBankReads(client: PluggyClient, banks: BankConnections, store: CardExpenseStore): OpenFinance {
  const readers = new Map<string, { revision: number; service: ReturnType<typeof createOpenFinance> }>();

  function reader(bank: LinkedBank) {
    const revision = banks.revision(bank.itemId);
    let entry = readers.get(bank.itemId);
    if (!entry || entry.revision !== revision) {
      entry = { revision, service: createOpenFinance(client.forItem(bank.itemId), bank.userId, store) };
      readers.set(bank.itemId, entry);
    }
    return entry.service;
  }

  async function read<T>(userId: string, callback: (bank: LinkedBank) => Promise<ConnectedResult<T>>) {
    const connected = await banks.active(userId);
    if (!connected.length) throw new OpenFinanceError(404, 'open_finance_unavailable', 'Dados conectados indisponíveis.');
    const entries = await Promise.allSettled(connected.map(async (bank) => ({ bank, result: await callback(bank) })));
    const stillActive = new Set((await banks.active(userId)).map(({ itemId }) => itemId));
    for (const key of readers.keys()) if (!stillActive.has(key)) readers.delete(key);
    const results = entries.flatMap((entry) =>
      entry.status === 'fulfilled' && stillActive.has(entry.value.bank.itemId) ? [entry.value] : []);
    const unavailableConnections = entries.flatMap((entry, index) =>
      entry.status === 'rejected' && stillActive.has(connected[index].itemId) ? [connected[index].institution] : []);
    if (!stillActive.size) throw new OpenFinanceError(404, 'open_finance_unavailable', 'Dados conectados indisponíveis.');
    if (!results.length) throw new PluggyCheckError('Não foi possível ler os dados conectados.');
    return {
      results, unavailableConnections, stale: results.some(({ result }) => result.stale),
      fetchedAt: results.map(({ result }) => result.fetchedAt).sort()[0],
    };
  }

  async function purchaseReader(userId: string, connectionId?: string) {
    const active = await banks.active(userId);
    const selected = connectionId ? active.find((bank) => bank.itemId === connectionId) : active.length === 1 ? active[0] : undefined;
    if (!selected || selected.sandbox) throw new OpenFinanceError(404, 'card_movement_not_found', 'Movimentação do cartão não encontrada.');
    return reader(selected);
  }

  return {
    async positions(userId, refresh) {
      const { results, ...status } = await read(userId, (bank) => reader(bank).positions(userId, refresh));
      return {
        ...status,
        data: {
          institution: results.length === 1 ? results[0].result.data.institution : 'Pluggy',
          connectionStatus: results.length === 1 ? results[0].result.data.connectionStatus : 'MULTIPLE',
          accounts: results.flatMap(({ bank, result }) => result.data.accounts.map((account) => ({
            ...account, connectionId: bank.itemId, sourceInstitution: result.data.institution, sandbox: bank.sandbox,
          }))),
          investments: results.flatMap(({ bank, result }) => result.data.investments.map((investment) => ({
            ...investment, connectionId: bank.itemId, sourceInstitution: result.data.institution, sandbox: bank.sandbox,
          }))),
        },
      };
    },
    async cardMovements(userId: string, range: DateRange, refresh) {
      const { results, ...status } = await read(userId, (bank) => reader(bank).cardMovements(userId, range, refresh));
      return {
        ...status,
        data: results.flatMap(({ bank, result }) => result.data.map((movement) => ({
          ...movement, connectionId: bank.itemId, sourceInstitution: bank.institution, sandbox: bank.sandbox,
          canConfirm: !bank.sandbox && movement.canConfirm,
        }))).sort((a, b) => b.postedOn.localeCompare(a.postedOn) || a.id.localeCompare(b.id)),
      };
    },
    async review(userId, id, connectionId) {
      return (await purchaseReader(userId, connectionId)).review(userId, id);
    },
    async confirm(userId, id, choice, expected, connectionId) {
      return (await purchaseReader(userId, connectionId)).confirm(userId, id, choice, expected);
    },
  };
}

export async function configuredBanks(env: NodeJS.ProcessEnv, appOrigin: string, db: CardExpenseStore & { banks: BankStore }) {
  const owner = z.uuid().safeParse(env.PLUGGY_OWNER_USER_ID?.trim());
  const clientId = env.PLUGGY_CLIENT_ID?.trim();
  const clientSecret = env.PLUGGY_CLIENT_SECRET?.trim();
  if (!owner.success || !clientId || !clientSecret) return undefined;
  const legacy = z.uuid().safeParse(env.PLUGGY_ITEM_ID?.trim());
  if (legacy.success) await db.banks.adoptLegacy(owner.data, legacy.data);
  const client = createPluggyClient({ clientId, clientSecret, itemId: legacy.success ? legacy.data : '' });
  const origin = new URL(appOrigin);
  const banks = createBankConnections(client, db.banks, {
    ownerId: owner.data, clientId,
    includeSandbox: env.PLUGGY_INCLUDE_SANDBOX === 'true' && env.NODE_ENV !== 'production',
    oauthOrigin: origin.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) ? origin.origin : undefined,
    webhookSecret: env.PLUGGY_WEBHOOK_SECRET?.trim(),
  });
  return { banks, openFinance: createBankReads(client, banks, db) };
}
