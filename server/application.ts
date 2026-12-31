/**
 * Propósito: Orquestra cadastro, sessão, lançamentos manuais e resumos por período.
 * Fluxo: Na aplicação, recebe operações do adaptador HTTP e usa as portas de persistência e autenticação.
 */

import { randomUUID } from 'node:crypto';
import type {
  Dashboard, DateRange, MovementTotals, MovementType, NewTransaction, Period, PeriodSummary,
  InvestmentDetails, InvestmentMovement, InvestmentPortfolio, NewInvestment, NewInvestmentMovement,
  NewInvestmentValuation, Transaction, TransactionCategory, User,
} from '../shared/contracts.js';
import { dateInSaoPaulo } from '../shared/contracts.js';
import { periodBounds, periodBuckets } from '../shared/periods.js';
import { cashFlowFor, reportedReturnFor } from './investments.js';
import type { InvestmentPersistence } from './investments.js';

export type FailureCode =
  | 'email_in_use'
  | 'invalid_credentials'
  | 'unauthorized'
  | 'invalid_category'
  | 'category_exists'
  | 'category_not_found'
  | 'invalid_bank'
  | 'request_conflict'
  | 'investment_not_found'
  | 'valuation_date_conflict'
  | 'future_investment_date'
  | 'default_account_missing';

export class ApplicationError extends Error {
  /** @param code Falha de aplicação que o adaptador HTTP pode traduzir em resposta. */
  constructor(readonly code: FailureCode) {
    super(code);
  }
}

export interface Persistence extends InvestmentPersistence {
  createUserWithDefaultAccount(user: User, passwordHash: string, accountId: string): Promise<boolean>;
  findCredentials(email: string): Promise<{ user: User; passwordHash: string } | undefined>;
  createSession(id: string, userId: string, expiresAt: number, now: number): Promise<void>;
  findSessionUser(id: string, userId: string, now: number): Promise<User | undefined>;
  revokeSession(id: string, userId: string): Promise<void>;
  listCategories(userId: string): Promise<TransactionCategory[]>;
  findCategory(id: string, userId: string): Promise<TransactionCategory | undefined>;
  createCategory(userId: string, input: { name: string; kind: MovementType }): Promise<TransactionCategory | undefined>;
  deleteCategory(userId: string, id: string): Promise<boolean>;
  findDefaultAccountId(userId: string): Promise<string | undefined>;
  hasBankConnection(userId: string, itemId: string): Promise<boolean>;
  saveTransaction(userId: string, accountId: string, transaction: Transaction, requestId: string | null): Promise<Transaction>;
  listTransactions(userId: string, bounds: DateRange): Promise<Transaction[]>;
}

export interface Passwords {
  hash(password: string): Promise<string>;
  verify(hash: string | undefined, password: string): Promise<boolean>;
}

export interface AccessTokens {
  sign(session: { id: string; userId: string; expiresAt: number }, now: number): Promise<string>;
  verify(token: string, now: number): Promise<{ id: string; userId: string } | undefined>;
}

export const SESSION_SECONDS = 60 * 60;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/**
 * Monta os casos de uso com os adaptadores escolhidos pelo ponto de composição.
 * @param db Porta que armazena usuários, contas, sessões e despesas.
 * @param passwords Porta que gera e verifica hashes de senha.
 * @param tokens Porta que emite e valida tokens de acesso.
 * @param clock Função que fornece o instante atual para expiração e mês padrão.
 * @returns Operações de autenticação, lançamento e consulta usadas pelo adaptador HTTP.
 */
export function createApplication(
  db: Persistence,
  passwords: Passwords,
  tokens: AccessTokens,
  clock = () => new Date(),
) {
  const nowInSeconds = () => Math.floor(clock().getTime() / 1000);

  function validateInvestmentDate(date: string) {
    if (date > dateInSaoPaulo(clock())) throw new ApplicationError('future_investment_date');
  }

  function requireInvestmentRecord<T>(record: T | undefined): T {
    if (record === undefined) throw new ApplicationError('investment_not_found');
    return record;
  }

  async function requireBank(userId: string, bankItemId?: string | null) {
    if (bankItemId && !await db.hasBankConnection(userId, bankItemId)) {
      throw new ApplicationError('invalid_bank');
    }
  }

  /**
   * Confirma a validade do token e a existência de sua sessão no banco.
   * @param token JWT presente no cookie, ou string vazia se ausente.
   * @returns Usuário autenticado e ID da sessão ativa.
   * @throws {ApplicationError} Se o token ou a sessão estiver inválido ou expirado.
   */
  async function authenticate(token: string) {
    const now = nowInSeconds();
    const session = await tokens.verify(token, now);
    const user = session && await db.findSessionUser(session.id, session.userId, now);
    if (!session || !user) throw new ApplicationError('unauthorized');
    return { user, sessionId: session.id };
  }

  return {
    /**
     * Cadastra o usuário e cria sua conta principal na mesma operação.
     * @param input Nome, e-mail e senha já validados pelo adaptador de entrada.
     * @returns Dados públicos do usuário cadastrado.
     * @throws {ApplicationError} Se o e-mail normalizado já estiver cadastrado.
     */
    async register(input: { name: string; email: string; password: string }) {
      const user = { id: randomUUID(), name: input.name, email: normalizeEmail(input.email) };
      const passwordHash = await passwords.hash(input.password);
      if (!await db.createUserWithDefaultAccount(user, passwordHash, randomUUID())) {
        throw new ApplicationError('email_in_use');
      }
      return user;
    },
    /**
     * Verifica as credenciais e inicia uma sessão revogável.
     * @param input E-mail e senha apresentados no login.
     * @returns Dados públicos do usuário e JWT da sessão.
     * @throws {ApplicationError} Se as credenciais forem inválidas.
     */
    async login(input: { email: string; password: string }) {
      const credentials = await db.findCredentials(normalizeEmail(input.email));
      const valid = await passwords.verify(credentials?.passwordHash, input.password);
      if (!valid || !credentials) throw new ApplicationError('invalid_credentials');

      const now = nowInSeconds();
      const { user } = credentials;
      const session = { id: randomUUID(), userId: user.id, expiresAt: now + SESSION_SECONDS };
      const token = await tokens.sign(session, now);
      await db.createSession(session.id, session.userId, session.expiresAt, now);
      return { user, token };
    },
    authenticate,
    /**
     * Revoga a sessão indicada por um token válido.
     * @param token JWT do cookie, ou string vazia se ausente.
     */
    async logout(token: string) {
      const session = await tokens.verify(token, nowInSeconds());
      if (session) await db.revokeSession(session.id, session.userId);
    },
    /**
     * Lista as categorias disponíveis para o usuário autenticado.
     * @param userId Identificador confirmado pela sessão.
     * @param movementType Tipo desejado. Sua ausência inclui ambos os tipos.
     * @returns Categorias com seus respectivos tipos.
     */
    async listCategories(userId: string, movementType?: MovementType) {
      const categories = await db.listCategories(userId);
      return movementType ? categories.filter((category) => category.kind === movementType) : categories;
    },
    async createCategory(userId: string, input: { name: string; kind: MovementType }) {
      const created = await db.createCategory(userId, input);
      if (!created) throw new ApplicationError('category_exists');
      return created;
    },
    async deleteCategory(userId: string, id: string) {
      if (!await db.deleteCategory(userId, id)) throw new ApplicationError('category_not_found');
    },
    /**
     * Registra uma entrada ou despesa na conta padrão do usuário autenticado.
     * @param userId Identificador confirmado pela sessão.
     * @param input Tipo e dados validados, com valor em centavos e data em YYYY-MM-DD.
     * @param requestId Chave de reenvio do usuário, ou null se ausente.
     * @returns Lançamento persistido, inclusive o registro original de um reenvio idêntico.
     * @throws {ApplicationError} Se a categoria for inválida, faltar conta padrão ou a chave já estiver associada a outros dados.
     */
    async createTransaction(userId: string, input: NewTransaction, requestId: string | null): Promise<Transaction> {
      const category = await db.findCategory(input.categoryId, userId);
      if (!category || category.kind !== input.movementType) throw new ApplicationError('invalid_category');
      const bankItemId = input.bankItemId || null;
      await requireBank(userId, bankItemId);
      const accountId = await db.findDefaultAccountId(userId);
      if (!accountId) throw new ApplicationError('default_account_missing');

      const transaction: Transaction = {
        id: randomUUID(),
        movementType: input.movementType,
        category: { id: category.id, name: category.name },
        amountCents: input.amountCents,
        occurredOn: input.occurredOn,
        description: input.description || null,
        bankItemId,
      };
      const saved = await db.saveTransaction(userId, accountId, transaction, requestId);
      if (
        saved.movementType !== transaction.movementType || saved.category.id !== transaction.category.id ||
        saved.amountCents !== transaction.amountCents || saved.occurredOn !== transaction.occurredOn ||
        saved.description !== transaction.description || (saved.bankItemId ?? null) !== (transaction.bankItemId ?? null)
      ) {
        throw new ApplicationError('request_conflict');
      }
      return saved;
    },
    /**
     * Preserva o contrato mensal das consultas de despesas anteriores ao seletor de períodos.
     * @param userId Identificador do usuário dono dos lançamentos.
     * @param month Mês em YYYY-MM. O padrão é o mês atual em São Paulo.
     * @returns Totais, agrupamentos e despesas no formato mensal original.
     */
    async dashboard(userId: string, month = dateInSaoPaulo(clock()).slice(0, 7)): Promise<Dashboard> {
      const bounds = periodBounds('month', `${month}-01`);
      const transactions = (await db.listTransactions(userId, bounds)).filter((entry) => entry.movementType === 'expense');
      const summary = summarizePeriod('month', bounds, transactions);
      return {
        month,
        totalCents: summary.totals.expenseCents,
        byCategory: summary.byCategory.map(({ id, name, totalCents }) => ({ id, name, totalCents })),
        byDayRange: summary.byPeriod.map(({ startDate, endDate, expenseCents }) => ({
          fromDay: Number(startDate.slice(8)), toDay: Number(endDate.slice(8)), totalCents: expenseCents,
        })),
        expenses: transactions.map(({ movementType, source, ...expense }) => expense),
      };
    },
    /**
     * Consulta o período uma vez e aplica o filtro aos agrupamentos e à lista.
     * @param userId Identificador do usuário dono dos lançamentos.
     * @param period Granularidade do período.
     * @param date Data civil de referência em YYYY-MM-DD.
     * @param categoryId Categoria opcional para os gráficos e lançamentos.
     * @returns Totais completos e visualizações restritas ao filtro.
     * @throws {ApplicationError} Se a categoria informada não existir.
     */
    async periodSummary(userId: string, period: Period, date: string, categoryId?: string, bankItemId?: string): Promise<PeriodSummary> {
      if (categoryId && !await db.findCategory(categoryId, userId)) throw new ApplicationError('invalid_category');
      await requireBank(userId, bankItemId);
      const bounds = periodBounds(period, date);
      const { transactions, investmentMovements } = await db.readPeriodActivity(userId, bounds, bankItemId);
      const summary = summarizePeriod(period, bounds, transactions, categoryId);
      return { ...summary, cashFlow: cashFlowFor(cashMovementTotals(transactions), investmentMovements) };
    },
    async investmentPortfolio(userId: string, period: Period, date: string, bankItemId?: string): Promise<InvestmentPortfolio> {
      await requireBank(userId, bankItemId);
      const bounds = periodBounds(period, date);
      const [investments, activity] = await Promise.all([
        db.listInvestments(userId, bankItemId),
        db.readPeriodActivity(userId, bounds, bankItemId),
      ]);
      const reportedValue = investments.reduce((sum, investment) => sum + BigInt(investment.latestValuation?.amountCents ?? 0), 0n);
      return {
        ...bounds, investments, reportedValueCents: reportedValue.toString(),
        cashFlow: cashFlowFor(cashMovementTotals(activity.transactions), activity.investmentMovements),
      };
    },
    async investmentDetails(userId: string, investmentId: string): Promise<InvestmentDetails> {
      const history = requireInvestmentRecord(await db.getInvestmentHistory(userId, investmentId));
      return { ...history, reportedReturn: reportedReturnFor(history) };
    },
    async createInvestment(userId: string, { initialValuation, ...metadata }: NewInvestment) {
      if (initialValuation) validateInvestmentDate(initialValuation.valuedOn);
      const bankItemId = metadata.bankItemId || null;
      await requireBank(userId, bankItemId);
      return db.saveInvestment(
        userId,
        { ...metadata, bankItemId, id: randomUUID() },
        initialValuation && { ...initialValuation, id: randomUUID() },
      );
    },
    async createInvestmentMovement(userId: string, investmentId: string, input: NewInvestmentMovement, requestId: string) {
      validateInvestmentDate(input.occurredOn);
      requireInvestmentRecord(await db.findInvestment(userId, investmentId));
      const accountId = await db.findDefaultAccountId(userId);
      if (!accountId) throw new ApplicationError('default_account_missing');
      const { kind, amountCents, occurredOn } = input;
      const fields = { kind, amountCents, occurredOn, description: input.description || null };
      const movement: InvestmentMovement = { ...fields, id: randomUUID() };
      // Os dados originais permitem repetir o envio mesmo depois de corrigir ou excluir o movimento.
      const payload = JSON.stringify({ investmentId, ...fields });
      const saved = await db.saveInvestmentMovement(userId, investmentId, accountId, movement, requestId, payload);
      if (saved.requestPayload !== payload) throw new ApplicationError('request_conflict');
      return { ...fields, id: saved.id };
    },
    async updateInvestmentMovement(userId: string, investmentId: string, id: string, input: NewInvestmentMovement) {
      validateInvestmentDate(input.occurredOn);
      return requireInvestmentRecord(await db.updateInvestmentMovement(userId, investmentId, id, input));
    },
    async deleteInvestmentMovement(userId: string, investmentId: string, id: string) {
      if (!await db.deleteInvestmentMovement(userId, investmentId, id)) throw new ApplicationError('investment_not_found');
    },
    async createInvestmentValuation(userId: string, investmentId: string, input: NewInvestmentValuation) {
      validateInvestmentDate(input.valuedOn);
      requireInvestmentRecord(await db.findInvestment(userId, investmentId));
      return db.saveInvestmentValuation(userId, investmentId, { ...input, id: randomUUID() });
    },
    async updateInvestmentValuation(userId: string, investmentId: string, id: string, input: NewInvestmentValuation) {
      validateInvestmentDate(input.valuedOn);
      return requireInvestmentRecord(await db.updateInvestmentValuation(userId, investmentId, id, input));
    },
    async deleteInvestmentValuation(userId: string, investmentId: string, id: string) {
      if (!await db.deleteInvestmentValuation(userId, investmentId, id)) throw new ApplicationError('investment_not_found');
    },
  };
}

export type Application = ReturnType<typeof createApplication>;

/**
 * Processa os lançamentos mantendo a distinção entre totais e filtro.
 * @param period Granularidade usada para dividir as barras.
 * @param bounds Limites inclusivos da consulta.
 * @param transactions Lançamentos no período, ordenados pelo adaptador.
 * @param categoryId Restrição opcional dos dados exibidos.
 * @returns Resumo com valores exatos em strings de centavos.
 */
function summarizePeriod(
  period: Period, bounds: DateRange, transactions: Transaction[], categoryId?: string,
): Omit<PeriodSummary, 'cashFlow'> {
  const ranges = periodBuckets(period, bounds).map((range) => ({ ...range, income: 0n, expense: 0n }));
  const categories = new Map<string, TransactionCategory & { total: bigint }>();
  const totals = { income: 0n, expense: 0n };
  const visible: Transaction[] = [];

  for (const entry of transactions) {
    const amount = BigInt(entry.amountCents);
    totals[entry.movementType] += amount;
    if (categoryId && entry.category.id !== categoryId) continue;

    visible.push(entry);
    const range = ranges.find((bucket) => entry.occurredOn >= bucket.startDate && entry.occurredOn <= bucket.endDate);
    if (range) range[entry.movementType] += amount;
    const category = categories.get(entry.category.id) ?? { ...entry.category, kind: entry.movementType, total: 0n };
    category.total += amount;
    categories.set(entry.category.id, category);
  }

  const byCategory = [...categories.values()]
    .sort((a, b) => {
      if (a.total === b.total) return a.name.localeCompare(b.name, 'pt-BR');
      return a.total > b.total ? -1 : 1;
    })
    .map(({ total, ...category }) => ({ ...category, totalCents: total.toString() }));
  const byPeriod = ranges.map(({ startDate, endDate, ...amounts }) => ({
    startDate, endDate, ...toMovementTotals(amounts),
  }));

  return { period, ...bounds, totals: toMovementTotals(totals), byCategory, byPeriod, transactions: visible };
}

/**
 * Serializa a soma exata para o contrato JSON.
 * @param totals Acumuladores por tipo em centavos.
 * @returns Totais monetários em representação decimal.
 */
function toMovementTotals(totals: Record<MovementType, bigint>): MovementTotals {
  return { incomeCents: totals.income.toString(), expenseCents: totals.expense.toString() };
}

function cashMovementTotals(transactions: Transaction[]): MovementTotals {
  const totals = { income: 0n, expense: 0n };
  for (const transaction of transactions) {
    if (transaction.source !== 'card') totals[transaction.movementType] += BigInt(transaction.amountCents);
  }
  return toMovementTotals(totals);
}
