export const MAX_AMOUNT_CENTS = 99_999_999_999_999;
export const MAX_DESCRIPTION = 300;
export const MIN_PASSWORD = 15;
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

export interface NewExpense {
  amountCents: number;
  occurredOn: string;
  categoryId: string;
  description?: string;
}

export interface Expense {
  id: string;
  amountCents: number;
  occurredOn: string;
  description: string | null;
  category: Category;
}

export interface Dashboard {
  month: string;
  totalCents: string;
  byCategory: Array<Category & { totalCents: string }>;
  byDayRange: Array<{ fromDay: number; toDay: number; totalCents: string }>;
  expenses: Expense[];
}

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
