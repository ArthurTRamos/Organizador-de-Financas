import assert from 'node:assert/strict';
import type { Transaction, PeriodSummary } from '../shared/contracts.js';
import type { ConnectedCardMovement, ConnectedPositions, ConnectedResult } from '../shared/open-finance.js';
import { test, ownerEmail, otherEmail, password } from './open-finance-fixture.js';

test('protege os dados conectados e confirma despesas sem duplicar compras ou alterar caixa', async ({ request, finance }) => {
  const api = finance.url + '/api';
  async function login(email: string) {
    const response = await request.post(api + '/auth/login', { data: { email, password }, headers: { Origin: finance.url } });
    assert.equal(response.status(), 200);
    return { Cookie: response.headers()['set-cookie'].split(';')[0], Origin: finance.url };
  }

  assert.equal((await request.get(api + '/open-finance/positions')).status(), 401);
  const other = await login(otherEmail);
  assert.equal((await request.get(api + '/open-finance/positions', { headers: other })).status(), 404);
  assert.equal(finance.calls(), 0);
  const headers = await login(ownerEmail);
  const positions: ConnectedResult<ConnectedPositions> = await (await request.get(api + '/open-finance/positions', { headers })).json();
  assert.deepEqual(positions.data.investments.map(({ netBalance }) => netBalance?.currency), ['BRL', 'USD']);
  const cachedCalls = finance.calls();
  await request.get(api + '/open-finance/positions', { headers });
  assert.equal(finance.calls(), cachedCalls);
  const query = '?period=day&date=' + finance.date;
  const cards = api + '/open-finance/card-movements';
  const history: ConnectedResult<ConnectedCardMovement[]> = await (await request.get(cards + query, { headers })).json();
  assert.equal(history.data.length, 4);
  assert.equal(history.data.find(({ id }) => id === finance.pendingId)?.canConfirm, false);
  assert.equal(history.data.find(({ id }) => id === finance.paymentId)?.kind, 'payment');
  assert.equal(history.data.find(({ id }) => id === finance.purchaseId)?.canConfirm, true);

  const manuallyEntered = await request.post(api + '/transactions', {
    headers, data: { categoryId: 'alimentacao', amountCents: 4225, occurredOn: finance.date, description: 'Padaria manual' },
  });
  const expense: Transaction = await manuallyEntered.json();
  const summary = async (): Promise<PeriodSummary> => (await request.get(api + '/dashboard' + query, { headers })).json();
  assert.equal((await summary()).cashFlow.netCashChangeCents, '-4225');
  const review = await request.get(cards + '/' + finance.purchaseId + '/review', { headers });
  assert.deepEqual((await review.json()).candidates.map((candidate: Transaction) => candidate.id), [expense.id]);
  const confirm = (id: string, choice: object, amountCents: number, credentials = headers) => request.post(
    cards + '/' + id + '/confirm', { headers: credentials, data: { choice, expected: { amountCents, postedOn: finance.date } } },
  );
  assert.equal((await confirm(finance.purchaseId, { transactionId: expense.id }, 4225, other)).status(), 404);
  assert.equal((await confirm(finance.purchaseId, { transactionId: expense.id }, 4224)).status(), 409);
  assert.equal((await confirm(finance.purchaseId, { transactionId: expense.id }, 4225)).status(), 200);
  assert.equal((await confirm(finance.replacementId, { transactionId: expense.id }, 4225)).status(), 200);
  assert.equal((await confirm(finance.paymentId, { categoryId: 'alimentacao' }, 14000)).status(), 422);
  const simultaneous = await Promise.all([
    confirm(finance.extraId, { categoryId: 'lazer' }, 3930), confirm(finance.extraId, { categoryId: 'lazer' }, 3930),
  ]);
  assert.deepEqual(simultaneous.map((response) => response.status()), [200, 200]);
  const created: Transaction[] = await Promise.all(simultaneous.map((response) => response.json()));
  assert.equal(created[0].id, created[1].id);
  const dashboard = await summary();
  assert.equal(dashboard.transactions.length, 2);
  assert.equal(dashboard.totals.expenseCents, '8155');
  assert.equal(dashboard.cashFlow.netCashChangeCents, '0');

  finance.fail();
  const stale = await request.post(api + '/open-finance/positions/refresh', { headers });
  assert.equal(stale.status(), 200);
  assert.equal((await stale.json()).stale, true);
  assert.equal((await summary()).totals.expenseCents, '8155');
});
