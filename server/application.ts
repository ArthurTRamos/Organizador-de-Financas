/**
 * Propósito: Orquestra cadastro, sessão, lançamento de despesas e resumo mensal.
 * Fluxo: Na aplicação, recebe operações do adaptador HTTP e usa as portas de persistência e autenticação.
 */

import { randomUUID } from 'node:crypto';
import type { Category, Dashboard, Expense, NewExpense, User } from '../shared/contracts.js';
import { dateInSaoPaulo } from '../shared/contracts.js';

export type FailureCode =
  | 'email_in_use'
  | 'invalid_credentials'
  | 'unauthorized'
  | 'invalid_category'
  | 'request_conflict'
  | 'default_account_missing';

export class ApplicationError extends Error {
  /** @param code Falha de aplicação que o adaptador HTTP pode traduzir em resposta. */
  constructor(readonly code: FailureCode) {
    super(code);
  }
}

export interface Persistence {
  createUserWithDefaultAccount(user: User, passwordHash: string, accountId: string): boolean;
  findCredentials(email: string): { user: User; passwordHash: string } | undefined;
  createSession(id: string, userId: string, expiresAt: number, now: number): void;
  findSessionUser(id: string, userId: string, now: number): User | undefined;
  revokeSession(id: string, userId: string): void;
  listExpenseCategories(): Category[];
  findExpenseCategory(id: string): Category | undefined;
  findDefaultAccountId(userId: string): string | undefined;
  saveExpense(userId: string, accountId: string, expense: Expense, requestId: string | null): Expense;
  listMonthExpenses(userId: string, month: string): Expense[];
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

  /**
   * Confirma a validade do token e a existência de sua sessão no banco.
   * @param token JWT presente no cookie, ou string vazia se ausente.
   * @returns Usuário autenticado e ID da sessão ativa.
   * @throws {ApplicationError} Se o token ou a sessão estiver inválido ou expirado.
   */
  async function authenticate(token: string) {
    const now = nowInSeconds();
    const session = await tokens.verify(token, now);
    const user = session && db.findSessionUser(session.id, session.userId, now);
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
      if (!db.createUserWithDefaultAccount(user, passwordHash, randomUUID())) {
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
      const credentials = db.findCredentials(normalizeEmail(input.email));
      const valid = await passwords.verify(credentials?.passwordHash, input.password);
      if (!valid || !credentials) throw new ApplicationError('invalid_credentials');

      const now = nowInSeconds();
      const { user } = credentials;
      const session = { id: randomUUID(), userId: user.id, expiresAt: now + SESSION_SECONDS };
      const token = await tokens.sign(session, now);
      db.createSession(session.id, session.userId, session.expiresAt, now);
      return { user, token };
    },
    authenticate,
    /**
     * Revoga a sessão indicada por um token válido.
     * @param token JWT do cookie, ou string vazia se ausente.
     */
    async logout(token: string) {
      const session = await tokens.verify(token, nowInSeconds());
      if (session) db.revokeSession(session.id, session.userId);
    },
    listExpenseCategories: () => db.listExpenseCategories(),
    /**
     * Registra uma despesa na conta padrão do usuário autenticado.
     * @param userId Identificador confirmado pela sessão.
     * @param input Dados validados, com valor em centavos e data em YYYY-MM-DD.
     * @param requestId Chave de reenvio do usuário, ou null se ausente.
     * @returns Despesa persistida, inclusive o registro original de um reenvio idêntico.
     * @throws {ApplicationError} Se a categoria for inválida, faltar conta padrão ou a chave já estiver associada a outros dados.
     */
    createExpense(userId: string, input: NewExpense, requestId: string | null): Expense {
      const category = db.findExpenseCategory(input.categoryId);
      if (!category) throw new ApplicationError('invalid_category');
      const accountId = db.findDefaultAccountId(userId);
      if (!accountId) throw new ApplicationError('default_account_missing');

      const expense = {
        id: randomUUID(),
        category,
        amountCents: input.amountCents,
        occurredOn: input.occurredOn,
        description: input.description || null,
      };
      const saved = db.saveExpense(userId, accountId, expense, requestId);
      if (
        saved.category.id !== expense.category.id || saved.amountCents !== expense.amountCents ||
        saved.occurredOn !== expense.occurredOn || saved.description !== expense.description
      ) {
        throw new ApplicationError('request_conflict');
      }
      return saved;
    },
    /**
     * Carrega as despesas do mês e monta o resumo.
     * @param userId Identificador do usuário dono dos lançamentos.
     * @param month Mês em YYYY-MM. O padrão é o mês atual em São Paulo.
     * @returns Totais em centavos, agrupamentos e despesas do período.
     */
    dashboard(userId: string, month = dateInSaoPaulo(clock()).slice(0, 7)): Dashboard {
      return summarizeMonth(month, db.listMonthExpenses(userId, month));
    },
  };
}

export type Application = ReturnType<typeof createApplication>;

/**
 * Agrupa os valores por categoria e pelas quatro faixas de dias do painel.
 * @param month Mês em YYYY-MM usado para determinar o último dia.
 * @param expenses Despesas do usuário já filtradas pelo mês.
 * @returns Resumo com totais em centavos representados como strings.
 */
function summarizeMonth(month: string, expenses: Expense[]): Dashboard {
  const lastDay = new Date(`${month}-01T00:00:00Z`);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);

  const ranges = [
    { fromDay: 1, toDay: 7, total: 0n },
    { fromDay: 8, toDay: 14, total: 0n },
    { fromDay: 15, toDay: 21, total: 0n },
    { fromDay: 22, toDay: lastDay.getUTCDate(), total: 0n },
  ];
  const categories = new Map<string, Category & { total: bigint }>();
  let total = 0n;

  for (const expense of expenses) {
    const amount = BigInt(expense.amountCents);
    const day = Number(expense.occurredOn.slice(8));
    // A última faixa começa no dia 22 e inclui os dias 29 a 31 quando existem.
    const range = ranges[Math.min(3, Math.floor((day - 1) / 7))];
    const category = categories.get(expense.category.id) ?? { ...expense.category, total: 0n };
    range.total += amount;
    category.total += amount;
    categories.set(category.id, category);
    total += amount;
  }

  const byCategory = [...categories.values()]
    .sort((a, b) => {
      if (a.total === b.total) return a.name.localeCompare(b.name, 'pt-BR');
      return a.total > b.total ? -1 : 1;
    })
    .map(({ total, ...category }) => ({ ...category, totalCents: total.toString() }));
  const byDayRange = ranges.map(({ total, ...range }) => ({ ...range, totalCents: total.toString() }));

  return { month, totalCents: total.toString(), byCategory, byDayRange, expenses };
}
