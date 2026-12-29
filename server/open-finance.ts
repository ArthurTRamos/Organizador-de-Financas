import { z } from 'zod';
import { dateInSaoPaulo, MAX_AMOUNT_CENTS, MAX_DESCRIPTION, type DateRange } from '../shared/contracts.js';
import type {
  CardPurchaseChoice, ConnectedAccount, ConnectedCardMovement, ConnectedInvestment, ConnectedMoney,
  ConnectedPositions, ConnectedResult,
} from '../shared/open-finance.js';
import type { CardExpenseStore, CardPurchase, CardSource } from './card-expenses.js';
import { PluggyCheckError, type PluggyAccount, type PluggyCardMovement, type PluggyItemClient,
  type PluggyInvestment } from './pluggy.js';

const cacheDuration = 5 * 60_000;

interface CachedRead<T> {
  value?: ConnectedResult<T>;
  inFlight?: Promise<ConnectedResult<T>>;
  retryAfter?: number;
}

class ConnectedCache<T> {
  private readonly entries = new Map<string, CachedRead<T>>();

  constructor(private readonly clock: () => Date) {}

  async read(key: string, load: () => Promise<T>, refresh = false, allowStale = true): Promise<ConnectedResult<T>> {
    const entry = this.entries.get(key) ?? {};
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (this.entries.size > 24) {
      const oldest = [...this.entries].find(([id, value]) => id !== key && !value.inFlight);
      if (oldest) this.entries.delete(oldest[0]);
    }
    const now = this.clock().getTime();
    if (!refresh && entry.value && now - Date.parse(entry.value.fetchedAt) < cacheDuration) return entry.value;
    if (!refresh && (entry.retryAfter ?? 0) > now && entry.value && allowStale) return { ...entry.value, stale: true };
    entry.inFlight ??= (async () => {
      try {
        const data = await load();
        entry.value = { data, fetchedAt: this.clock().toISOString(), stale: false };
        entry.retryAfter = undefined;
        return entry.value;
      } finally {
        entry.inFlight = undefined;
      }
    })();
    try {
      return await entry.inFlight;
    } catch (error) {
      if (!entry.value || !allowStale) throw error;
      entry.retryAfter = now + 30_000;
      return { ...entry.value, stale: true };
    }
  }
}

export class OpenFinanceError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

const unavailableMovement = () => new OpenFinanceError(404, 'card_movement_not_found', 'Movimentação do cartão não encontrada.');
const invalidPurchase = () => new OpenFinanceError(422, 'invalid_card_purchase', 'Esta movimentação não pode ser confirmada como despesa.');

const uuid = z.uuid();
const day = z.iso.date();
const clean = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim();

function civilDate(value: string | null | undefined) {
  const date = day.safeParse(value?.slice(0, 10));
  return date.success ? date.data : null;
}

function money(value: number | null | undefined, currency: string | null | undefined): ConnectedMoney | null {
  if (value == null) return null;
  const scaled = Math.abs(value) * 100;
  const cents = Math.round(scaled + scaled * Number.EPSILON) * Math.sign(value);
  return Number.isSafeInteger(cents) ? { cents: String(cents), currency: currency ?? null } : null;
}

function isCard(account: PluggyAccount) {
  return account.type === 'CREDIT' && (account.subtype === 'CREDIT_CARD' || (!account.subtype && account.creditData != null));
}

function accountPosition(account: PluggyAccount): ConnectedAccount | undefined {
  if (!account.id || (account.type !== 'BANK' && !isCard(account))) return undefined;
  return {
    id: account.id, name: clean(account.name), type: isCard(account) ? 'card' : 'bank',
    balance: money(account.balance, account.currencyCode), reportedAt: civilDate(account.updatedAt),
    brand: account.creditData?.brand ?? null,
    limit: money(account.creditData?.creditLimit, account.currencyCode),
    availableLimit: money(account.creditData?.availableCreditLimit, account.currencyCode),
    dueOn: civilDate(account.creditData?.balanceDueDate),
  };
}

function investmentPosition(entry: PluggyInvestment): ConnectedInvestment {
  return {
    id: entry.id ?? '', name: clean(entry.name), institution: entry.institution?.name ?? null,
    kind: entry.subtype || entry.type, status: entry.status ?? null,
    netBalance: money(entry.balance, entry.currencyCode), grossAmount: money(entry.amount, entry.currencyCode),
    originalAmount: money(entry.amountOriginal, entry.currencyCode),
    valuedOn: civilDate(entry.date), dueOn: civilDate(entry.dueDate), quantity: entry.quantity ?? null,
    rate: entry.rate ?? null, rateType: entry.rateType ?? null,
  };
}

function movementKind(movement: PluggyCardMovement): ConnectedCardMovement['kind'] {
  switch (movement.providerCode) {
    case 'PAGAMENTO_FATURA': return 'payment';
    case 'ESTORNO': return 'refund';
    default: return movement.type === 'CREDIT' && /^(credit card payment|pagamento (da|de) fatura)$/i.test(movement.category ?? '')
      ? 'payment' : 'movement';
  }
}

function isPurchase(movement: PluggyCardMovement, today: string) {
  const postedOn = civilDate(movement.date);
  const amount = money(Math.abs(movement.amount), movement.currencyCode);
  return postedOn !== null && postedOn <= today && movement.type === 'DEBIT' && movement.status === 'POSTED' &&
    movementKind(movement) === 'movement' && movement.currencyCode === 'BRL' && amount !== null &&
    Number(amount.cents) > 0 && Number(amount.cents) <= MAX_AMOUNT_CENTS;
}

function shiftDate(date: string, days: number) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().split('T')[0];
}

export function createOpenFinance(
  client: PluggyItemClient, ownerId: string, store: CardExpenseStore, clock = () => new Date(),
) {
  const accountsCache = new ConnectedCache<PluggyAccount[]>(clock);
  const positionCache = new ConnectedCache<ConnectedPositions>(clock);
  const movementsCache = new ConnectedCache<Array<{ movement: PluggyCardMovement; cardName: string }>>(clock);
  const sourceOf = (movement: PluggyCardMovement): CardSource => ({
    userId: ownerId, itemId: client.itemId, cardId: movement.accountId,
    externalId: movement.id, sourceKey: movement.providerId ? 'provider:' + movement.providerId : 'pluggy:' + movement.id,
  });

  const accounts = (refresh = false, allowStale = true) => accountsCache.read('accounts', client.accounts, refresh, allowStale);

  function assertOwner(userId: string) {
    if (userId !== ownerId) throw new OpenFinanceError(404, 'open_finance_unavailable', 'Dados conectados indisponíveis.');
  }

  async function purchaseFor(id: string): Promise<CardPurchase> {
    const cardList = (await accounts(false, false)).data;
    let movement: PluggyCardMovement;
    try {
      movement = await client.movement(id);
    } catch (error) {
      if (error instanceof PluggyCheckError && error.status === 404) throw unavailableMovement();
      throw error;
    }
    if (movement.id !== id || !cardList.some((card) => isCard(card) && card.id === movement.accountId)) throw unavailableMovement();
    if (!isPurchase(movement, dateInSaoPaulo(clock()))) throw invalidPurchase();
    return {
      source: sourceOf(movement),
      amountCents: Number(money(Math.abs(movement.amount), movement.currencyCode)?.cents),
      occurredOn: civilDate(movement.date)!,
      description: clean(movement.description).slice(0, MAX_DESCRIPTION),
    };
  }

  return {
    positions(userId: string, refresh = false) {
      assertOwner(userId);
      return positionCache.read('positions', async () => {
        const [item, linkedAccounts, investments] = await Promise.all([
          client.item(), accounts(refresh, false), client.investments(),
        ]);
        return {
          institution: clean(item.connector.name), connectionStatus: item.status,
          accounts: linkedAccounts.data.flatMap((row) => {
            const position = accountPosition(row);
            return position ? [position] : [];
          }),
          investments: investments.map(investmentPosition),
        };
      }, refresh);
    },
    async cardMovements(userId: string, range: DateRange, refresh = false): Promise<ConnectedResult<ConnectedCardMovement[]>> {
      assertOwner(userId);
      const { startDate, endDate } = range;
      const result = await movementsCache.read(startDate + '/' + endDate, async () => {
        const cards = (await accounts(false, false)).data.filter((account) => isCard(account) && account.id && uuid.safeParse(account.id).success);
        return (await Promise.all(cards.map(async (card) => {
          const id = card.id!;
          const rows = await client.cardMovements(id, startDate, endDate);
          const unique = new Map(rows.filter((row) => row.accountId === id).map((row) => [row.id, row]));
          return [...unique.values()].map((movement) => ({ movement, cardName: clean(card.name) }));
        }))).flat();
      }, refresh);
      const links = await store.cardLinks(userId, client.itemId, result.data.map(({ movement }) => sourceOf(movement)));
      const ids = new Map<string, string>();
      for (const link of links) {
        ids.set(link.cardId + '/' + link.sourceKey, link.transactionId);
        ids.set(link.cardId + '/pluggy:' + link.externalId, link.transactionId);
      }
      const today = dateInSaoPaulo(clock());
      const data = result.data.flatMap(({ movement, cardName }): ConnectedCardMovement[] => {
        const postedOn = civilDate(movement.date);
        const amount = money(Math.abs(movement.amount), movement.currencyCode);
        if (!postedOn || postedOn < startDate || postedOn > endDate || !amount) return [];
        const source = sourceOf(movement);
        const expenseId = ids.get(source.cardId + '/' + source.sourceKey) ??
          ids.get(source.cardId + '/pluggy:' + source.externalId) ?? null;
        const { installmentNumber, totalInstallments } = movement.creditCardMetadata ?? {};
        return [{
          id: movement.id, cardName, postedOn, amount, description: clean(movement.description),
          direction: movement.type === 'CREDIT' ? 'credit' : 'debit', kind: movementKind(movement),
          status: movement.status ?? null, installment: installmentNumber && totalInstallments
            ? installmentNumber + '/' + totalInstallments : null,
          canConfirm: !result.stale && !expenseId && isPurchase(movement, today), expenseId,
        }];
      });
      return { ...result, data: data.sort((a, b) => b.postedOn.localeCompare(a.postedOn) || a.id.localeCompare(b.id)) };
    },
    async review(userId: string, id: string) {
      assertOwner(userId);
      const purchase = await purchaseFor(id);
      return { candidates: await store.cardExpenseCandidates(purchase, shiftDate(purchase.occurredOn, -31), shiftDate(purchase.occurredOn, 31)) };
    },
    async confirm(userId: string, id: string, choice: CardPurchaseChoice, expected: { amountCents: number; postedOn: string }) {
      assertOwner(userId);
      const purchase = await purchaseFor(id);
      if (purchase.amountCents !== expected.amountCents || purchase.occurredOn !== expected.postedOn) {
        throw new OpenFinanceError(409, 'card_purchase_changed', 'A movimentação mudou. Atualize os dados antes de confirmar.');
      }
      const expense = await store.confirmCardExpense(purchase, choice);
      if (!expense) throw new OpenFinanceError(422, 'invalid_card_expense', 'Selecione uma categoria de despesa ou um lançamento seu de mesmo valor.');
      return expense;
    },
  };
}

type SingleBankReads = ReturnType<typeof createOpenFinance>;

export interface OpenFinance {
  positions: SingleBankReads['positions'];
  cardMovements: SingleBankReads['cardMovements'];
  review(userId: string, id: string, connectionId?: string): ReturnType<SingleBankReads['review']>;
  confirm(
    userId: string, id: string, choice: CardPurchaseChoice, expected: { amountCents: number; postedOn: string }, connectionId?: string,
  ): ReturnType<SingleBankReads['confirm']>;
}
