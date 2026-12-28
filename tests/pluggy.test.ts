import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPluggy } from '../scripts/pluggy-check.js';

const env = {
  PLUGGY_CLIENT_ID: 'client-test',
  PLUGGY_CLIENT_SECRET: 'secret-test',
  PLUGGY_ITEM_ID: '21f68d86-9acd-4f0d-8b88-00ba75bdeafe',
};

test('valida configuração antes de chamar a Pluggy', async () => {
  const noRequests = async () => assert.fail('A configuração inválida não deve chegar à rede');
  await assert.rejects(checkPluggy({ ...env, PLUGGY_CLIENT_SECRET: '' }, noRequests), /PLUGGY_CLIENT_SECRET/);
  await assert.rejects(checkPluggy({ ...env, PLUGGY_ITEM_ID: 'incorreto' }, noRequests), /PLUGGY_ITEM_ID deve ser o UUID/);
});

test('distingue uma lista vazia de uma resposta inválida', async () => {
  const reply = async (url: RequestInfo | URL) => {
    switch (new URL(String(url)).pathname) {
      case '/auth': return Response.json({ apiKey: 'api-key-test' });
      case `/items/${env.PLUGGY_ITEM_ID}`: return Response.json({ connector: { name: 'Banco Teste' }, status: 'UPDATED' });
      case '/accounts': return Response.json({ page: 1, totalPages: 0, results: [] });
      case '/v2/investments': return Response.json({ results: [], next: null });
      default: return assert.fail('Endpoint inesperado');
    }
  };
  const report = await checkPluggy(env, reply);
  assert.deepEqual(report.accounts, []);
  assert.deepEqual(report.investments, []);
  await assert.rejects(checkPluggy(env, async (url) => new URL(String(url)).pathname === '/accounts'
    ? Response.json({ results: 'inesperado' })
    : reply(url)), /Consulta de contas: resposta inesperada/);
});

test('informa status da falha sem expor dados da resposta', async () => {
  await assert.rejects(checkPluggy(env, async () =>
    Response.json({ message: env.PLUGGY_CLIENT_SECRET }, { status: 401 })),
  { message: 'Autenticação: credenciais rejeitadas (HTTP 401).' });
});

test('distingue tempo limite de falha de comunicação', async (context) => {
  context.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  await assert.rejects(checkPluggy(env, async (_url, options) => {
    options?.signal?.throwIfAborted();
    assert.fail('O sinal deveria estar abortado');
  }), { message: 'Autenticação: tempo limite excedido.' });
});

test('não envia a API Key a um destino definido pelo cursor', async () => {
  let investmentRequests = 0;
  await assert.rejects(checkPluggy(env, async (url) => {
    const address = new URL(String(url));
    assert.equal(address.origin, 'https://api.pluggy.ai');
    switch (address.pathname) {
      case '/auth': return Response.json({ apiKey: 'api-key-test' });
      case `/items/${env.PLUGGY_ITEM_ID}`: return Response.json({ connector: { name: 'Banco Teste' }, status: 'UPDATED' });
      case '/accounts': return Response.json({ page: 1, totalPages: 1, results: [] });
      case '/v2/investments':
        investmentRequests += 1;
        return Response.json({ results: [], next: 'https://ignorar.example/redirect' });
      default: return assert.fail('Endpoint inesperado');
    }
  }), /Consulta de investimentos: cursor inesperado/);
  assert.equal(investmentRequests, 1);
});
