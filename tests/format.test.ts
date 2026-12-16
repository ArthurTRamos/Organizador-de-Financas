/**
 * Propósito: Verifica a conversão de valores, a navegação mensal e a data civil.
 * Fluxo: Na suíte unitária, exercita as funções de formatação do frontend e o calendário compartilhado.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { dateInSaoPaulo } from '../shared/contracts.js';
import { formatMoney, readMoney, stepMonth } from '../web/src/format.js';

test('valores em reais mantêm os centavos na entrada e na exibição', () => {
  assert.equal(readMoney('1.234,05'), 123405);
  assert.equal(readMoney('120,00'), 12000);
  assert.equal(readMoney('120.05'), 12005);
  assert.equal(readMoney('0,01'), 1);
  assert.equal(readMoney('1,005'), undefined);
  assert.equal(readMoney('0,00'), undefined);
  assert.equal(readMoney('1.000.000.000.000,00'), undefined);
  assert.equal(formatMoney('9999999999999999999'), 'R$\u00a099.999.999.999.999.999,99');
});

test('o mês avança e retrocede na virada do ano', () => {
  assert.equal(stepMonth('2025-12', 1), '2026-01');
  assert.equal(stepMonth('2026-01', -1), '2025-12');
});

test('a data civil em São Paulo muda na meia-noite local', () => {
  assert.equal(dateInSaoPaulo(new Date('2026-12-01T02:59:59Z')), '2026-11-30');
  assert.equal(dateInSaoPaulo(new Date('2026-12-01T03:00:00Z')), '2026-12-01');
});
