import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from '@playwright/test';
import { createApplication } from '../server/application.js';
import { createBankConnections } from '../server/bank-connections.js';
import { configuredBanks, createBankReads } from '../server/configured-banks.js';
import { createHttpApp } from '../server/http.js';
import { createPluggyClient } from '../server/pluggy.js';
import { createAccessTokens, createPasswords } from '../server/security.js';
import { openSqlite } from '../server/sqlite.js';

test('persiste bancos do proprietário, recupera Webhook e mantém as outras conexões ao desconectar', async ({ request }) => {
  const db = await openSqlite(':memory:');
  const server = createServer();
  try {
    const itemId = randomUUID();
    const sandboxId = randomUUID();
    const legacyId = randomUUID();
    const otherItemId = randomUUID();
    const foreignItemId = randomUUID();
    const items = new Map<string, { attempt: string | null; id: number; sandbox: boolean; name: string; open: boolean }>();
    items.set(legacyId, { attempt: null, id: 83, sandbox: false, name: 'MeuPluggy', open: false });
    items.set(otherItemId, { attempt: randomUUID(), id: 601, sandbox: false, name: 'Outro banco', open: true });
    items.set(foreignItemId, { attempt: randomUUID(), id: 601, sandbox: false, name: 'Item sem vínculo local', open: true });
    const now = new Date();
    const clientId = 'fake-client';
    const secret = 'webhook-unit-fixture';
    const tokenRequests: Array<{ itemId?: string; options: { clientUserId: string; oauthRedirectUri: string } }> = [];
    const client = createPluggyClient({ clientId, clientSecret: 'test-only' }, async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/auth') return Response.json({ apiKey: 'fake-api-key' });
      if (url.pathname === '/connectors') return Response.json({ results: [
        { id: 601, country: 'BR', isSandbox: false, isOpenFinance: true },
        { id: 600, country: 'BR', isSandbox: true, isOpenFinance: true },
        { id: 83, country: 'BR', isSandbox: false, isOpenFinance: false },
      ] });
      if (url.pathname === '/connect_token') {
        tokenRequests.push(JSON.parse(String(init?.body)));
        return Response.json({ accessToken: 'widget-token' });
      }
      if (url.pathname.startsWith('/items/')) {
        const id = url.pathname.slice('/items/'.length);
        const item = items.get(id);
        if (!item) return Response.json({}, { status: 404 });
        if (init?.method === 'DELETE') {
          items.delete(id);
          return new Response(null, { status: 204 });
        }
        return Response.json({
          id, clientUserId: item.attempt, status: 'UPDATED', createdAt: now.toISOString(), updatedAt: now.toISOString(),
          connector: { id: item.id, name: item.name, country: 'BR', isSandbox: item.sandbox, isOpenFinance: item.open },
        });
      }
      const id = url.searchParams.get('itemId')!;
      if (url.pathname === '/accounts') return Response.json({ page: 1, totalPages: 1, results: [
        { id: randomUUID(), name: 'Conta', type: 'BANK', currencyCode: 'BRL', balance: 123 },
      ] });
      if (url.pathname === '/v2/investments') return Response.json({
        results: [{ id, type: 'FIXED_INCOME', name: 'CDB', balance: 100, currencyCode: 'BRL' }], next: null,
      });
      return Response.json({}, { status: 404 });
    });
    const app = createApplication(db, await createPasswords(), createAccessTokens(randomBytes(32)));
    const password = 'uma senha de teste longa';
    const owner = await app.register({ name: 'Arthur Ramos', email: 'owner@example.test', password });
    const otherUser = await app.register({ name: 'Outra pessoa', email: 'other@example.test', password });
    const env = { PLUGGY_CLIENT_ID: clientId, PLUGGY_CLIENT_SECRET: 'test-only', PLUGGY_OWNER_USER_ID: owner.id };
    assert.deepEqual(await configuredBanks({ ...env, PLUGGY_ITEM_ID: legacyId }, 'https://frontend.example.test', db)?.banks.active(owner.id), []);
    await db.banks.importConnection({
      userId: otherUser.id, itemId: otherItemId, institution: 'Outro banco', status: 'UPDATED',
      executionStatus: null, sandbox: false, legacy: false, updatedAt: now,
    });
    const banks = createBankConnections(client, db.banks, {
      ownerId: owner.id, clientId, includeSandbox: true, oauthOrigin: 'https://frontend.example.test', webhookSecret: secret,
    }, () => now);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const origin = 'http://127.0.0.1:' + address.port;
    const api = origin + '/api';
    server.on('request', createHttpApp(app, { appOrigin: origin, banks, openFinance: createBankReads(client, banks, db) }));
    async function login(email: string) {
      const res = await request.post(api + '/auth/login', { headers: { Origin: origin }, data: { email, password } });
      assert.equal(res.status(), 200);
      return { Origin: origin, Cookie: res.headers()['set-cookie'].split(';')[0] };
    }
    const headers = await login('owner@example.test');
    const other = await login('other@example.test');
    assert.equal((await request.post(api + '/banks/connect', { headers: other, data: {} })).status(), 404);
    const post = (path: string, data: object) => request.post(api + path, { headers, data });
    assert.equal((await request.post(api + '/banks/import/preview', { headers: other, data: { itemId: legacyId } })).status(), 404);
    assert.equal((await post('/banks/import/preview', { itemId: otherItemId })).status(), 404);
    assert.equal((await post('/banks/import', { itemId: foreignItemId })).status(), 404);
    assert.equal((await post('/banks/import/preview', { itemId: 'inválido' })).status(), 400);
    assert.equal((await post('/banks/import/preview', { itemId: randomUUID() })).status(), 404);

    const preview = await post('/banks/import/preview', { itemId: legacyId });
    assert.equal(preview.status(), 200);
    assert.equal((await preview.json()).institution, 'MeuPluggy');
    assert.deepEqual((await (await request.get(api + '/banks', { headers })).json()).connections, []);
    const imports = await Promise.all([post('/banks/import', { itemId: legacyId }), post('/banks/import', { itemId: legacyId })]);
    assert.deepEqual(imports.map((response) => response.status()), [200, 200]);
    assert.equal((await (await request.get(api + '/banks', { headers })).json()).connections.length, 1);

    const start = await post('/banks/connect', {});
    assert.equal(start.status(), 200);
    const attempt = await start.json();
    assert.deepEqual(attempt.connectorIds, [601, 600]);
    assert.match(tokenRequests[0].options.oauthRedirectUri, /bancos\?conexao=/);
    const path = '/banks/connect/' + attempt.id;
    assert.equal((await post(path, { itemId: otherItemId })).status(), 404);
    assert.deepEqual(await (await request.get(api + path, { headers })).json(), { connection: null });

    items.set(itemId, { attempt: attempt.id, id: 601, sandbox: false, name: 'Banco real', open: true });
    const completions = await Promise.all([post(path, { itemId }), post(path, { itemId })]);
    assert.deepEqual(completions.map((response) => response.status()), [200, 200]);
    const reconnect = await (await post('/banks/connect', { itemId })).json();
    assert.equal(reconnect.updateItem, itemId);
    assert.equal(tokenRequests.at(-1)?.itemId, itemId);
    assert.equal((await post('/banks/connect/' + reconnect.id, { itemId })).status(), 200);

    const sandbox = await (await post('/banks/connect', {})).json();
    items.set(sandboxId, { attempt: sandbox.id, id: 600, sandbox: true, name: 'Sandbox', open: true });
    const payload = JSON.stringify({ clientId, event: 'item/created', itemId: sandboxId });
    const timestamp = String(Math.floor(now.getTime() / 1000));
    const mac = createHmac('sha256', secret).update(timestamp + '.' + payload).digest('hex');
    assert.equal((await request.post(api + '/open-finance/webhook', { data: JSON.parse(payload) })).status(), 401);
    assert.equal((await request.post(api + '/open-finance/webhook', {
      data: payload, headers: { 'Content-Type': 'application/json', 'X-Pluggy-Signature': 't=' + timestamp + ',v1=' + mac },
    })).status(), 204);
    const resumed = await (await request.get(api + '/banks/connect/' + sandbox.id, { headers })).json();
    assert.equal(resumed.connection.sandbox, true);
    const positions = await (await request.get(api + '/open-finance/positions', { headers })).json();
    assert.deepEqual(positions.data.investments.map(({ sandbox }: { sandbox: boolean }) => sandbox).sort(), [false, false, true]);
    const revived = configuredBanks({ ...env, PLUGGY_INCLUDE_SANDBOX: 'true' }, 'https://frontend.example.test', db);
    assert.deepEqual(new Set((await revived?.banks.active(owner.id))?.map((row) => row.itemId)), new Set([legacyId, itemId, sandboxId]));

    assert.equal((await request.delete(api + '/banks/' + itemId, { headers: other })).status(), 404);
    assert.equal((await request.delete(api + '/banks/' + itemId, { headers })).status(), 204);
    assert.equal((await request.delete(api + '/banks/' + itemId, { headers })).status(), 204);
    const remaining = await (await request.get(api + '/open-finance/positions', { headers })).json();
    assert.deepEqual(new Set(remaining.data.accounts.map(({ connectionId }: { connectionId: string }) => connectionId)),
      new Set([legacyId, sandboxId]));
    assert.equal((await post(path, { itemId })).status(), 404);
    assert.equal((await request.delete(api + '/banks/' + legacyId, { headers })).status(), 204);
    assert.equal((await post('/banks/import', { itemId: legacyId })).status(), 409);
    assert.equal((await db.banks.find(owner.id, legacyId))?.lifecycle, 'disconnected');
  } finally {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
