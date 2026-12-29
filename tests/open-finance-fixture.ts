import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { test as base } from '@playwright/test';
import { createApplication } from '../server/application.js';
import { createBankConnections } from '../server/bank-connections.js';
import { createHttpApp } from '../server/http.js';
import { createOpenFinance } from '../server/open-finance.js';
import { createPluggyClient } from '../server/pluggy.js';
import { createAccessTokens, createPasswords } from '../server/security.js';
import { openSqlite } from '../server/sqlite.js';
import { dateInSaoPaulo } from '../shared/contracts.js';

export const password = 'uma senha de teste longa';
export const ownerEmail = 'proprietario@example.test';
export const otherEmail = 'outro@example.test';

export const test = base.extend<{ finance: {
  url: string; importItemId: string; date: string; purchaseId: string; replacementId: string; extraId: string; pendingId: string; paymentId: string;
  fail: () => void; calls: () => number;
} }>({
  finance: async ({}, use) => {
    const itemId = randomUUID();
    const importItemId = randomUUID();
    const accountId = randomUUID();
    const bankingId = randomUUID();
    const purchaseId = randomUUID();
    const replacementId = randomUUID();
    const extraId = randomUUID();
    const pendingId = randomUUID();
    const paymentId = randomUUID();
    const nextId = randomUUID();
    const date = dateInSaoPaulo();
    let responsesFail = false;
    let calls = 0;
    const baseMovement = {
      accountId, currencyCode: 'BRL', date: date + 'T00:00:00.000Z', type: 'DEBIT', status: 'POSTED',
    };
    const rows = [
      { ...baseMovement, id: purchaseId, description: 'Compra Padaria', amount: 42.25 },
      { ...baseMovement, id: extraId, description: 'Compra Livraria', amount: -39.30 },
      { ...baseMovement, id: pendingId, description: 'Compra pendente', amount: 12, status: 'PENDING' },
      { ...baseMovement, id: paymentId, description: 'Pagamento cartão', amount: -140, type: 'CREDIT', providerCode: 'PAGAMENTO_FATURA' },
    ];
    const client = createPluggyClient({ clientId: 'fake-client', clientSecret: 'fake-secret' }, async (input) => {
      const address = new URL(String(input));
      calls += 1;
      if (responsesFail) return Response.json({ error: 'private data' }, { status: 503 });
      switch (address.pathname) {
        case '/auth': return Response.json({ apiKey: 'private-key' });
        case '/items/' + itemId: return Response.json({ connector: { name: 'Banco de teste' }, status: 'UPDATED' });
        case '/items/' + importItemId: return Response.json({
          id: importItemId, connector: { name: 'Segundo banco', isSandbox: false, isOpenFinance: true }, status: 'UPDATED',
        });
        case '/accounts': return Response.json({ page: 1, totalPages: 1, results: [
          { id: bankingId, type: 'BANK', name: 'Conta conectada', balance: 99.15, currencyCode: 'BRL' },
          { id: accountId, type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'Cartão conectado', balance: 175, currencyCode: 'BRL' },
        ] });
        case '/v2/investments': return Response.json({ next: null, results: [
          { id: 'cdb', name: 'CDB conectado', type: 'CDB', balance: 120.31, currencyCode: 'BRL', date },
          { id: 'fund', name: 'Fundo conectado', type: 'FUND', balance: 70, currencyCode: 'USD', date },
        ] });
        case '/v2/transactions':
          assert.equal(address.searchParams.get('accountId'), accountId);
          return address.searchParams.has('after') ? Response.json({ results: rows.slice(2), next: null }) : Response.json({
            results: rows.slice(0, 2), next: '?accountId=' + accountId + '&after=' + nextId,
          });
        case '/transactions/' + replacementId:
          return Response.json({ ...rows[0], id: replacementId, description: 'Compra Padaria - fatura fechada' });
        default: {
          const path = address.pathname;
          const match = rows.find((row) => path === '/transactions/' + row.id);
          return match ? Response.json(match) : Response.json({}, { status: 404 });
        }
      }
    });

    const db = await openSqlite(':memory:');
    try {
      const application = createApplication(db, await createPasswords(), createAccessTokens(randomBytes(32)));
      const owner = await application.register({ email: ownerEmail, name: 'Proprietário', password });
      await application.register({ email: otherEmail, name: 'Outro usuário', password });
      const openFinance = createOpenFinance(client.forItem(itemId), owner.id, db);
      await db.banks.importConnection({
        userId: owner.id, itemId, institution: 'Banco de teste', status: 'UPDATED', executionStatus: null,
        updatedAt: new Date(), sandbox: false, legacy: true,
      });
      const banks = createBankConnections(client, db.banks, {
        ownerId: owner.id, clientId: 'fake-client', includeSandbox: true,
      });
      // Reserve the server first so the application can use its exact same-origin URL.
      const { createServer } = await import('node:http');
      const server = createServer();
      server.listen(0, '127.0.0.1');
      try {
        await once(server, 'listening');
        const bound = server.address();
        assert(bound && typeof bound !== 'string');
        const url = 'http://127.0.0.1:' + bound.port;
        server.on('request', createHttpApp(application, { appOrigin: url, webDirectory: resolve('web/dist'), openFinance, banks }));
        await use({
          url, importItemId, date, purchaseId, replacementId, extraId, pendingId, paymentId,
          fail: () => { responsesFail = true; }, calls: () => calls,
        });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      await db.close();
    }
  },
});
