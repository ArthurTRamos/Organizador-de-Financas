import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from '@playwright/test';
import { checkPluggy } from '../scripts/pluggy-check.js';
import { createPluggyClient } from '../server/pluggy.js';

test('consulta a conexão e percorre todas as páginas de contas e investimentos', async () => {
  const credentials = { clientId: 'client-test', clientSecret: 'secret-test' };
  const itemId = '21f68d86-9acd-4f0d-8b88-00ba75bdeafe';
  const key = 'api-key-test';
  const requests: Array<{ method?: string; url: URL; key?: string | string[] }> = [];
  let authBody = '';
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    requests.push({ method: request.method, url, key: request.headers['x-api-key'] });
    response.setHeader('Content-Type', 'application/json');
    switch (url.pathname) {
      case '/auth':
        for await (const chunk of request) authBody += chunk;
        response.end(JSON.stringify({ apiKey: key }));
        break;
      case `/items/${itemId}`:
        response.end(JSON.stringify({ connector: { name: 'Banco Teste' }, status: 'UPDATED', executionStatus: 'SUCCESS' }));
        break;
      case '/accounts': {
        const page = Number(url.searchParams.get('page'));
        const account = page === 1
          ? { name: 'Conta teste', type: 'BANK', balance: 500.25, number: '9999-9' }
          : { name: 'Cartão teste', type: 'CREDIT', balance: 120, owner: 'Titular Teste' };
        response.end(JSON.stringify({ page, totalPages: 2, results: [{ ...account, currencyCode: 'BRL' }] }));
        break;
      }
      case '/v2/investments': {
        const secondPage = url.searchParams.get('after') === 'cursor/teste';
        const investment = secondPage
          ? { name: 'ETF teste', type: 'ETF', balance: null, amount: 21.50, currencyCode: 'USD' }
          : { name: 'CDB teste', type: 'FIXED_INCOME', balance: 0, amount: 100, currencyCode: 'BRL' };
        response.end(JSON.stringify({
          results: [investment], next: secondPage ? null : `?itemId=${itemId}&after=cursor%2Fteste`,
        }));
        break;
      }
      default:
        response.statusCode = 404;
        response.end('{}');
    }
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const client = createPluggyClient(credentials, (input, options) => {
      const url = new URL(String(input));
      assert.equal(url.origin, 'https://api.pluggy.ai');
      assert.equal(options?.redirect, 'error');
      return fetch(`http://127.0.0.1:${address.port}${url.pathname}${url.search}`, options);
    });
    const report = await checkPluggy(client.forItem(itemId));
    assert.deepEqual(JSON.parse(authBody), credentials);
    assert.deepEqual(requests.map(({ method, url, key: apiKey }) => [method, url.pathname, apiKey]), [
      ['POST', '/auth', undefined],
      ['GET', `/items/${itemId}`, key],
      ['GET', '/accounts', key],
      ['GET', '/accounts', key],
      ['GET', '/v2/investments', key],
      ['GET', '/v2/investments', key],
    ]);
    assert(requests.slice(2).every(({ url }) => url.searchParams.get('itemId') === itemId));
    assert.equal(requests.at(-1)?.url.search, `?itemId=${itemId}&after=cursor%2Fteste`);
    assert.equal(report.institution, 'Banco Teste');
    assert.equal(report.status, 'UPDATED');
    assert.deepEqual(report.accounts.map((account) => account.Referência), ['Saldo informado', 'Saldo do cartão informado']);
    assert.deepEqual(report.investments.map((investment) => investment.Referência), ['Saldo líquido', 'Valor bruto']);
    assert.match(report.investments[0].Valor, /0,00$/);
    assert.equal(report.investments[1].Moeda, 'USD');
    assert.doesNotMatch(JSON.stringify(report), /9999-9|Titular Teste|api-key-test/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
