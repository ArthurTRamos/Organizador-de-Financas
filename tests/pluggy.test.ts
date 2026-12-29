import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPluggy } from '../scripts/pluggy-check.js';
import { createPluggyClient, pluggyConfiguration } from '../server/pluggy.js';

const env = {
  PLUGGY_CLIENT_ID: 'client-test',
  PLUGGY_CLIENT_SECRET: 'secret-test',
};

const itemId = '21f68d86-9acd-4f0d-8b88-00ba75bdeafe';
const checkWith = (transport: typeof fetch) => checkPluggy(createPluggyClient(pluggyConfiguration(env), transport).forItem(itemId));

test('valida as credenciais da aplicação sem exigir um Item no ambiente', () => {
  assert.throws(() => pluggyConfiguration({ ...env, PLUGGY_CLIENT_SECRET: '' }), /PLUGGY_CLIENT_SECRET/);
  assert.deepEqual(pluggyConfiguration(env), { clientId: 'client-test', clientSecret: 'secret-test' });
});

test('distingue uma lista vazia de uma resposta inválida', async () => {
  const reply = async (url: RequestInfo | URL) => {
    switch (new URL(String(url)).pathname) {
      case '/auth': return Response.json({ apiKey: 'api-key-test' });
      case `/items/${itemId}`: return Response.json({ connector: { name: 'Banco Teste' }, status: 'UPDATED' });
      case '/accounts': return Response.json({ page: 1, totalPages: 0, results: [] });
      case '/v2/investments': return Response.json({ results: [], next: null });
      default: return assert.fail('Endpoint inesperado');
    }
  };
  const report = await checkWith(reply);
  assert.deepEqual(report.accounts, []);
  assert.deepEqual(report.investments, []);
  await assert.rejects(checkWith(async (url) => new URL(String(url)).pathname === '/accounts'
    ? Response.json({ results: 'inesperado' })
    : reply(url)), /Consulta de contas: resposta inesperada/);
});

test('informa status da falha sem expor dados da resposta', async () => {
  await assert.rejects(checkWith(async () =>
    Response.json({ message: env.PLUGGY_CLIENT_SECRET }, { status: 401 })),
  { message: 'Autenticação: credenciais rejeitadas (HTTP 401).' });
});

test('distingue tempo limite de falha de comunicação', async (context) => {
  context.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  await assert.rejects(checkWith(async (_url, options) => {
    options?.signal?.throwIfAborted();
    assert.fail('O sinal deveria estar abortado');
  }), { message: 'Autenticação: tempo limite excedido.' });
});

test('não envia a API Key a um destino definido pelo cursor', async () => {
  let investmentRequests = 0;
  await assert.rejects(checkWith(async (url) => {
    const address = new URL(String(url));
    assert.equal(address.origin, 'https://api.pluggy.ai');
    switch (address.pathname) {
      case '/auth': return Response.json({ apiKey: 'api-key-test' });
      case `/items/${itemId}`: return Response.json({ connector: { name: 'Banco Teste' }, status: 'UPDATED' });
      case '/accounts': return Response.json({ page: 1, totalPages: 1, results: [] });
      case '/v2/investments':
        investmentRequests += 1;
        return Response.json({ results: [], next: 'https://ignorar.example/redirect' });
      default: return assert.fail('Endpoint inesperado');
    }
  }), /Consulta de investimentos: cursor inesperado/);
  assert.equal(investmentRequests, 1);
});
