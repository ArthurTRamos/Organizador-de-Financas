/**
 * Propósito: Converte valores monetários e formata datas para a interface.
 * Fluxo: Na apresentação, converte a entrada do formulário em centavos e prepara os dados da API para exibição.
 */

import { MAX_AMOUNT_CENTS } from '../../shared/contracts.js';
import type { DateRange, Period } from '../../shared/contracts.js';

/**
 * Converte a seleção direta numa data civil aceita pelo painel.
 * @param period Granularidade selecionada.
 * @param fields Dia de referência ou ano e mês preenchidos no seletor.
 * @returns Data em YYYY-MM-DD ou undefined se a seleção for inválida.
 */
export function periodSelectionDate(period: Period, fields: { date: string; year: string; month: string }) {
  const usesDate = period === 'day' || period === 'week';
  if (!usesDate && !/^\d{1,4}$/.test(fields.year)) return undefined;
  const date = usesDate ? fields.date :
    `${fields.year.padStart(4, '0')}-${period === 'month' ? fields.month : '01'}-01`;
  if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) return undefined;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : undefined;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const civilDateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', dateStyle: 'short' });
const shortMonthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });

/**
 * Formata centavos em reais sem perder precisão em totais grandes.
 * @param cents Quantidade inteira de centavos, como número ou string decimal.
 * @returns Valor exibível no formato monetário pt-BR.
 */
export function formatMoney(cents: string | number) {
  const value = BigInt(cents);
  const magnitude = value < 0n ? -value : value;
  const fraction = String(magnitude % 100n).padStart(2, '0');
  const money = brl.formatToParts(magnitude / 100n).map((part) => part.type === 'fraction' ? fraction : part.value).join('');
  return value < 0n ? `−${money}` : money;
}

/**
 * Converte a entrada de valores em reais no inteiro esperado pela API.
 * @param value Valor sem símbolo monetário, com até duas casas decimais.
 * @param allowZero Permite zero ao informar uma posição de investimento.
 * @returns Centavos inteiros ou undefined se o valor for inválido ou exceder o limite.
 */
export function readMoney(value: string, allowZero = false): number | undefined {
  const normalized = value.trim();
  const ptBr = /^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(normalized);
  const decimalPoint = ptBr ? null : /^(\d+)\.(\d{1,2})$/.exec(normalized);
  const match = ptBr ?? decimalPoint;
  if (!match) return undefined;

  const whole = match[1].replaceAll('.', '');
  const digits = whole + (match[2] ?? '').padEnd(2, '0');
  const cents = Number(digits);
  return cents >= (allowZero ? 0 : 1) && cents <= MAX_AMOUNT_CENTS ? cents : undefined;
}

/**
 * Formata o período para o seletor de mês.
 * @param month Mês em YYYY-MM.
 * @returns Nome do mês e ano em português.
 */
const formatMonth = (month: string) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));

/**
 * Formata a data civil de um lançamento.
 * @param date Data em YYYY-MM-DD.
 * @returns Dia e mês abreviado em português, sem ajuste de fuso.
 */
export const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));
export const formatCivilDate = (date: string) => civilDateFormat.format(new Date(`${date}T00:00:00Z`));

/**
 * Formata o intervalo que aparece no seletor de períodos.
 * @param period Granularidade selecionada.
 * @param bounds Limites inclusivos em YYYY-MM-DD.
 * @returns Rótulo em português com o ano e os limites que identificam o período.
 */
export function formatPeriod(period: Period, bounds: DateRange) {
  const start = new Date(`${bounds.startDate}T00:00:00Z`);
  switch (period) {
    case 'day':
      return civilDateFormat.format(start);
    case 'week':
      return `${civilDateFormat.format(start)} – ${civilDateFormat.format(new Date(`${bounds.endDate}T00:00:00Z`))}`;
    case 'month':
      return formatMonth(bounds.startDate.slice(0, 7));
    case 'year':
      return bounds.startDate.slice(0, 4);
  }
}

/**
 * Formata um rótulo compacto para cada grupo de barras e linha da tabela.
 * @param period Granularidade selecionada.
 * @param bucket Limites inclusivos do grupo.
 * @returns Dia, faixa de dias ou mês do agrupamento.
 */
export function formatBucket(period: Period, bucket: DateRange) {
  switch (period) {
    case 'day':
    case 'week':
      return `${bucket.startDate.slice(8)}/${bucket.startDate.slice(5, 7)}`;
    case 'month':
      return `${Number(bucket.startDate.slice(8))}–${Number(bucket.endDate.slice(8))}`;
    case 'year':
      return shortMonthFormat.format(new Date(`${bucket.startDate}T00:00:00Z`)).replace('.', '');
  }
}
