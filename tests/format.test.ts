/**
 * Propósito: Verifica a conversão de valores, a navegação mensal e a data civil.
 * Fluxo: Na suíte unitária, exercita as funções de formatação do frontend e o calendário compartilhado.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { dateInSaoPaulo } from '../shared/contracts.js';
import { adjacentPeriod, periodBounds, periodBuckets } from '../shared/periods.js';
import { formatMoney, periodSelectionDate, readMoney } from '../web/src/format.js';

test('a seleção direta aceita meses, anos e dias civis válidos', () => {
  const fields = { date: '2024-02-29', year: '2025', month: '12' };
  assert.equal(periodSelectionDate('month', fields), '2025-12-01');
  assert.equal(periodSelectionDate('year', { ...fields, year: '1' }), '0001-01-01');
  assert.equal(periodSelectionDate('week', fields), '2024-02-29');
  assert.equal(periodSelectionDate('day', { ...fields, date: '2025-02-29' }), undefined);
  assert.equal(periodSelectionDate('year', { ...fields, year: '0' }), undefined);
  assert.equal(periodSelectionDate('month', { ...fields, month: '13' }), undefined);
});

test('valores em reais mantêm os centavos na entrada e na exibição', () => {
  assert.equal(readMoney('1.234,05'), 123405);
  assert.equal(readMoney('120,00'), 12000);
  assert.equal(readMoney('120.05'), 12005);
  assert.equal(readMoney('0,01'), 1);
  assert.equal(readMoney('1,005'), undefined);
  assert.equal(readMoney('0,00'), undefined);
  assert.equal(readMoney('0,00', true), 0);
  assert.equal(readMoney('1.000.000.000.000,00'), undefined);
  assert.equal(formatMoney('9999999999999999999'), 'R$\u00a099.999.999.999.999.999,99');
  assert.equal(formatMoney('-1'), '−R$\u00a00,01');
});

test('o mês avança e retrocede na virada do ano', () => {
  assert.equal(adjacentPeriod(periodBounds('month', '2025-12-15'), 1), '2026-01-01');
  assert.equal(adjacentPeriod(periodBounds('month', '2026-01-15'), -1), '2025-12-31');
});

test('a data civil em São Paulo muda na meia-noite local', () => {
  assert.equal(dateInSaoPaulo(new Date('2026-12-01T02:59:59Z')), '2026-11-30');
  assert.equal(dateInSaoPaulo(new Date('2026-12-01T03:00:00Z')), '2026-12-01');
});

test('a semana inicia na segunda-feira e atravessa a virada do ano', () => {
  const week = periodBounds('week', '2027-01-01');
  assert.deepEqual(week, { startDate: '2026-12-28', endDate: '2027-01-03' });
  assert.deepEqual(periodBounds('week', '2027-01-03'), week);
  assert.equal(adjacentPeriod(week, 1), '2027-01-04');
  assert.equal(adjacentPeriod(week, -1), '2026-12-27');
  assert.equal(periodBuckets('week', week).length, 7);
});

test('os agrupamentos respeitam dia, fim de fevereiro e o intervalo disponível', () => {
  const day = periodBounds('day', '2024-02-29');
  assert.deepEqual(periodBuckets('day', day), [{ startDate: '2024-02-29', endDate: '2024-02-29' }]);
  assert.deepEqual(periodBuckets('month', periodBounds('month', '2024-02-25')).at(-1),
    { startDate: '2024-02-22', endDate: '2024-02-29' });
  const months = periodBuckets('year', periodBounds('year', '2026-12-31'));
  assert.equal(months.length, 12);
  assert.equal(months[1].endDate, '2026-02-28');
  assert.equal(adjacentPeriod(periodBounds('week', '0001-01-01'), -1), undefined);
  assert.equal(adjacentPeriod(periodBounds('week', '9999-12-31'), 1), undefined);
});
