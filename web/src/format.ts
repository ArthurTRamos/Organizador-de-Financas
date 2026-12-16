import { MAX_AMOUNT_CENTS } from '../../shared/contracts.js';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function formatMoney(cents: string | number) {
  const value = BigInt(cents);
  const reais = value / 100n;
  const fraction = String(value % 100n).padStart(2, '0');
  return brl.formatToParts(reais).map((part) => part.type === 'fraction' ? fraction : part.value).join('');
}

export function readMoney(value: string): number | undefined {
  const normalized = value.trim();
  const ptBr = /^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(normalized);
  const decimalPoint = ptBr ? null : /^(\d+)\.(\d{1,2})$/.exec(normalized);
  const match = ptBr ?? decimalPoint;
  if (!match) return undefined;

  const whole = match[1].replaceAll('.', '');
  const digits = whole + (match[2] ?? '').padEnd(2, '0');
  const cents = Number(digits);
  return cents > 0 && cents <= MAX_AMOUNT_CENTS ? cents : undefined;
}

export const formatMonth = (month: string) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));
export const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

export function stepMonth(month: string, amount: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 7);
}
