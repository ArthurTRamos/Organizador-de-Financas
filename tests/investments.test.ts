import assert from 'node:assert/strict';
import test from 'node:test';
import { cashFlowFor, reportedReturnFor, type InvestmentHistory } from '../server/investments.js';

test('calcula fluxos do período em centavos inteiros, inclusive variação negativa', () => {
  assert.deepEqual(cashFlowFor({ incomeCents: '9007199254740992', expenseCents: '9007199254740993' }, [
    { kind: 'contribution', amountCents: 200 },
    { kind: 'redemption', amountCents: 100 },
  ]), { contributionCents: '200', redemptionCents: '100', netCashChangeCents: '-101' });
});

test('calcula rendimento pelos fechamentos e inclui somente movimentos entre as duas datas', () => {
  const history: InvestmentHistory = {
    id: 'investment', name: 'Reserva', institution: 'Banco X', kind: 'CDB',
    valuations: [
      { id: 'latest', valuedOn: '2026-11-30', amountCents: 121000 },
      { id: 'previous', valuedOn: '2026-10-31', amountCents: 100000 },
    ],
    movements: [
      { id: 'after', kind: 'contribution', occurredOn: '2026-12-01', amountCents: 30000, description: null },
      { id: 'included', kind: 'contribution', occurredOn: '2026-11-30', amountCents: 20000, description: null },
      { id: 'before', kind: 'contribution', occurredOn: '2026-10-31', amountCents: 10000, description: null },
    ],
  };
  assert.deepEqual(reportedReturnFor(history), { fromDate: '2026-10-31', toDate: '2026-11-30', amountCents: '1000' });
  assert.equal(reportedReturnFor({ ...history, valuations: history.valuations.slice(0, 1) }), null);
});
