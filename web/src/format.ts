/**
 * Propósito: Converte valores monetários e formata datas para a interface.
 * Fluxo: Na apresentação, converte a entrada do formulário em centavos e prepara os dados da API para exibição.
 */

import { MAX_AMOUNT_CENTS } from '../../shared/contracts.js';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * Formata centavos em reais sem perder precisão em totais grandes.
 * @param cents Quantidade inteira e não negativa de centavos, como número ou string decimal.
 * @returns Valor exibível no formato monetário pt-BR.
 */
export function formatMoney(cents: string | number) {
  const value = BigInt(cents);
  const reais = value / 100n;
  const fraction = String(value % 100n).padStart(2, '0');
  return brl.formatToParts(reais).map((part) => part.type === 'fraction' ? fraction : part.value).join('');
}

/**
 * Converte a entrada de valores em reais no inteiro esperado pela API.
 * @param value Valor positivo sem símbolo monetário, com até duas casas decimais.
 * @returns Centavos inteiros ou undefined se o valor for inválido ou exceder o limite.
 */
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

/**
 * Formata o período para o seletor de mês.
 * @param month Mês em YYYY-MM.
 * @returns Nome do mês e ano em português.
 */
export const formatMonth = (month: string) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));

/**
 * Formata a data civil de um lançamento.
 * @param date Data em YYYY-MM-DD.
 * @returns Dia e mês abreviado em português, sem ajuste de fuso.
 */
export const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

/**
 * Desloca um período mensal pelo intervalo indicado.
 * @param month Mês de referência em YYYY-MM.
 * @param amount Quantidade inteira de meses, positiva para avançar e negativa para voltar.
 * @returns Mês de destino em YYYY-MM, considerando a virada de ano.
 */
export function stepMonth(month: string, amount: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 7);
}
