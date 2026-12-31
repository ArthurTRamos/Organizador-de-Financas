/**
 * Propósito: Define os formatos de dados, limites e calendário usados pela Clara.
 * Fluxo: Na fronteira HTTP, mantém os contratos comuns ao frontend e ao backend.
 */

export const MAX_AMOUNT_CENTS = 99_999_999_999_999;
export const MAX_DESCRIPTION = 300;
export const MIN_PASSWORD = 5;
export const TIME_ZONE = 'America/Sao_Paulo';

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface Category {
  id: string;
  name: string;
}

export const MOVEMENT_TYPES = ['expense', 'income'] as const;
export type MovementType = typeof MOVEMENT_TYPES[number];

export interface TransactionCategory extends Category {
  kind: MovementType;
  custom?: boolean;
}

export interface NewTransaction {
  movementType: MovementType;
  amountCents: number;
  occurredOn: string;
  categoryId: string;
  description?: string;
  bankItemId?: string | null;
}

export interface Expense {
  id: string;
  amountCents: number;
  occurredOn: string;
  description: string | null;
  category: Category;
}

export interface Transaction extends Expense {
  movementType: MovementType;
  source?: 'card';
  bankItemId?: string | null;
}

export const PERIODS = ['day', 'week', 'month', 'year'] as const;
export type Period = typeof PERIODS[number];

export interface DateRange {
  startDate: string;
  endDate: string;
}

export interface MovementTotals {
  incomeCents: string;
  expenseCents: string;
}

export interface CashFlow {
  contributionCents: string;
  redemptionCents: string;
  netCashChangeCents: string;
}

export interface PeriodSummary extends DateRange {
  period: Period;
  totals: MovementTotals;
  cashFlow: CashFlow;
  byCategory: Array<TransactionCategory & { totalCents: string }>;
  byPeriod: Array<DateRange & MovementTotals>;
  transactions: Transaction[];
}

export const INVESTMENT_MOVEMENT_TYPES = ['contribution', 'redemption'] as const;
export type InvestmentMovementType = typeof INVESTMENT_MOVEMENT_TYPES[number];

export interface NewInvestmentValuation {
  valuedOn: string;
  amountCents: number;
}

export interface InvestmentValuation extends NewInvestmentValuation {
  id: string;
}

export interface NewInvestment {
  name: string;
  institution: string;
  kind: string;
  bankItemId?: string | null;
  initialValuation?: NewInvestmentValuation;
}

export interface Investment {
  id: string;
  name: string;
  institution: string;
  kind: string;
  bankItemId?: string | null;
}

export interface NewInvestmentMovement {
  kind: InvestmentMovementType;
  amountCents: number;
  occurredOn: string;
  description?: string | null;
}

export interface InvestmentMovement extends NewInvestmentMovement {
  id: string;
  description: string | null;
}

export interface InvestmentReturn {
  fromDate: string;
  toDate: string;
  amountCents: string;
}

export interface InvestmentPortfolio extends DateRange {
  cashFlow: CashFlow;
  reportedValueCents: string;
  investments: Array<Investment & { latestValuation: InvestmentValuation | null }>;
}

export interface InvestmentDetails extends Investment {
  movements: InvestmentMovement[];
  valuations: InvestmentValuation[];
  reportedReturn: InvestmentReturn | null;
}

// Contrato do painel mensal de despesas para chamadas anteriores ao seletor de períodos.
export interface Dashboard {
  month: string;
  totalCents: string;
  byCategory: Array<Category & { totalCents: string }>;
  byDayRange: Array<{ fromDay: number; toDay: number; totalCents: string }>;
  expenses: Expense[];
}

/**
 * Obtém a data civil em São Paulo para um instante.
 * @param now Instante de referência. O padrão é o instante atual.
 * @returns Data em YYYY-MM-DD, independentemente do fuso do ambiente.
 */
export function dateInSaoPaulo(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
