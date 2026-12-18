/**
 * Propósito: Define limites e agrupamentos dos períodos do painel.
 * Fluxo: A interface usa as mesmas regras de navegação e calendário do caso de uso de resumo.
 */

import type { DateRange, Period } from './contracts.js';

const firstDate = new Date('0001-01-01T00:00:00Z');
const lastDate = new Date('9999-12-31T00:00:00Z');

/**
 * Desloca uma data civil por dias de calendário.
 * @param date Data em UTC usada apenas como referência de calendário.
 * @param days Quantidade de dias a avançar ou recuar.
 * @returns Nova data civil, sem modificar a referência.
 */
function shiftDay(date: Date, days: number) {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
}

/**
 * Calcula os limites inclusivos do período que contém uma data.
 * @param period Período selecionado.
 * @param date Data de referência válida em YYYY-MM-DD.
 * @returns Datas inicial e final, dentro do calendário aceito pela API.
 */
export function periodBounds(period: Period, date: string): DateRange {
  const start = new Date(`${date}T00:00:00Z`);
  const end = new Date(start);

  switch (period) {
    case 'week': {
      const elapsedDays = (start.getUTCDay() + 6) % 7;
      start.setUTCDate(start.getUTCDate() - elapsedDays);
      end.setUTCDate(end.getUTCDate() + 6 - elapsedDays);
      break;
    }
    case 'month':
      start.setUTCDate(1);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      break;
    case 'year':
      start.setUTCMonth(0, 1);
      end.setUTCMonth(11, 31);
      break;
  }

  return {
    startDate: (start < firstDate ? firstDate : start).toISOString().slice(0, 10),
    endDate: (end > lastDate ? lastDate : end).toISOString().slice(0, 10),
  };
}

/**
 * Encontra uma data de referência no período adjacente.
 * @param bounds Limites inclusivos do período atual.
 * @param direction -1 para o período anterior e 1 para o próximo.
 * @returns Uma data no período solicitado, ou undefined no limite do calendário.
 */
export function adjacentPeriod(bounds: DateRange, direction: -1 | 1): string | undefined {
  const edge = direction === -1 ? bounds.startDate : bounds.endDate;
  const date = shiftDay(new Date(`${edge}T00:00:00Z`), direction);
  return date >= firstDate && date <= lastDate ? date.toISOString().slice(0, 10) : undefined;
}

/**
 * Divide o período nos intervalos que aparecem no gráfico.
 * @param period Granularidade selecionada.
 * @param bounds Limites inclusivos do período calculados por periodBounds.
 * @returns Um intervalo no dia, dias na semana, quatro faixas no mês ou meses no ano.
 */
export function periodBuckets(period: Period, bounds: DateRange): DateRange[] {
  switch (period) {
    case 'day':
      return [bounds];
    case 'week': {
      const dates: DateRange[] = [];
      let date: string | undefined = bounds.startDate;
      while (date && date <= bounds.endDate) {
        dates.push({ startDate: date, endDate: date });
        date = adjacentPeriod({ startDate: date, endDate: date }, 1);
      }
      return dates;
    }
    case 'month': {
      const month = bounds.startDate.slice(0, 7);
      return [
        { startDate: bounds.startDate, endDate: `${month}-07` },
        { startDate: `${month}-08`, endDate: `${month}-14` },
        { startDate: `${month}-15`, endDate: `${month}-21` },
        { startDate: `${month}-22`, endDate: bounds.endDate },
      ];
    }
    case 'year': {
      const year = bounds.startDate.slice(0, 4);
      return Array.from({ length: 12 }, (_, index) =>
        periodBounds('month', `${year}-${String(index + 1).padStart(2, '0')}-01`));
    }
  }
}
