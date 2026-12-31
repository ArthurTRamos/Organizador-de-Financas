/**
 * Propósito: Verifica cadastro, sessão, lançamentos, resumos e atualização do banco.
 * Fluxo: Na integração, o Playwright chama Express, os casos de uso, Prisma e SQLite reais.
 */

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { test as baseTest } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { decodeJwt, SignJWT } from 'jose';
import { createApplication, SESSION_SECONDS } from '../server/application.js';
import { createHttpApp } from '../server/http.js';
import { createAccessTokens, createPasswords } from '../server/security.js';
import { openSqlite } from '../server/sqlite.js';
import { MAX_AMOUNT_CENTS } from '../shared/contracts.js';
import type { InvestmentDetails, InvestmentMovement, InvestmentPortfolio, PeriodSummary, TransactionCategory } from '../shared/contracts.js';

const test = baseTest.extend<{
  localApi: {
    baseURL: string;
    dbPath: string;
    origin: string;
    signingKey: Uint8Array;
    advanceClock: (seconds: number) => void;
  };
}>({
  // O relógio controlado permite testar a expiração sem esperar o tempo real de sessão.
  localApi: async ({}, use) => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-test-'));
    const dbPath = join(directory, 'test.sqlite');
    let db: Awaited<ReturnType<typeof openSqlite>> | undefined;
    let server: Server | undefined;
    try {
      db = await openSqlite(dbPath);
      const signingKey = randomBytes(32);
      const tokens = createAccessTokens(signingKey);
      const origin = 'https://clara.test';
      let date = new Date('2026-12-01T01:00:00Z');
      const application = createApplication(db, await createPasswords(), tokens, () => date);
      server = createHttpApp(application, { appOrigin: origin }).listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert(address && typeof address !== 'string');
      await use({
        baseURL: `http://127.0.0.1:${address.port}/api`,
        dbPath,
        origin,
        signingKey,
        advanceClock: (seconds) => { date = new Date(date.getTime() + seconds * 1000); },
      });
    } finally {
      const runningServer = server;
      if (runningServer?.listening) await new Promise<void>((resolve) => runningServer.close(() => resolve()));
      await db?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
});

test('cadastro, JWT, lançamentos, filtros de período e persistência', async ({ request, localApi }) => {
  const { baseURL, dbPath, origin, signingKey, advanceClock } = localApi;
  const password = 'uma senha de teste longa';

  /**
   * Consulta um recurso da API e permite informar o cookie em teste.
   * @param path Caminho do recurso a partir de /api.
   * @param cookie Par nome-valor do cookie de sessão.
   * @returns Resposta HTTP da consulta.
   */
  function get(path: string, cookie?: string) {
    return request.get(baseURL + path, { headers: cookie ? { Cookie: cookie } : {} });
  }

  /**
   * Envia dados de teste com os cabeçalhos usados para conferir sessão, origem e reenvio.
   * @param path Caminho da rota a partir de /api.
   * @param body Dados JSON a enviar.
   * @param cookie Cookie de sessão quando exigido pela rota.
   * @param originHeader Origem que o servidor receberá.
   * @param requestId Chave de reenvio opcional.
   * @returns Resposta HTTP da API.
   */
  function post(path: string, body: object, cookie?: string, originHeader = origin, requestId?: string) {
    return request.post(baseURL + path, {
      headers: { Origin: originHeader, ...(cookie && { Cookie: cookie }),
        ...(requestId && { 'Idempotency-Key': requestId }) },
      data: body,
    });
  }

  /**
   * Autentica um usuário e extrai o cookie para chamadas autenticadas.
   * @param email E-mail de uma das contas cadastradas pelo teste.
   * @returns Resposta de login e par nome-valor do cookie emitido.
   */
  async function login(email: string) {
    const response = await post('/auth/login', { email, password });
    assert.equal(response.status(), 200);
    const header = response.headers()['set-cookie'];
    assert(header);
    return { response, cookie: header.split(';')[0] };
  }

  const signup = { name: 'Ana Silva', email: '  Ana@Example.test ', password };
  const creation = await post('/auth/register', signup);
  assert.equal(creation.status(), 201);
  const user = await creation.json();
  assert.equal(user.email, 'ana@example.test');
  assert.deepEqual(Object.keys(user).sort(), ['email', 'id', 'name']);
  assert.equal((await post('/auth/register', { ...signup, email: user.email })).status(), 409);
  assert.equal((await post('/auth/register', { ...signup, email: 'bruna@example.test' })).status(), 201);
  assert.equal((await get('/dashboard')).status(), 401);

  const missing = await post('/auth/login', { email: 'missing@example.test', password });
  const wrong = await post('/auth/login', { email: user.email, password: 'senha incorreta' });
  assert.equal(missing.status(), 401);
  assert.deepEqual(await missing.json(), await wrong.json());

  const { response, cookie } = await login(' ANA@EXAMPLE.TEST ');
  const cookieHeader = response.headers()['set-cookie']!;
  assert.match(cookieHeader, /__Host-clara_session=.*; Max-Age=3600; Path=\//);
  assert.match(cookieHeader, /; HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await get('/auth/me', cookie)).status(), 200);
  assert.equal((await get('/auth/me', cookie + 'x')).status(), 401);
  const claims = decodeJwt(cookie.slice(cookie.indexOf('=') + 1));
  const badAudience = await new SignJWT(claims)
    .setAudience('another-app')
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .sign(signingKey);
  assert.equal((await get('/auth/me', `__Host-clara_session=${badAudience}`)).status(), 401);

  const second = await login('bruna@example.test');
  const categories = await (await get('/categories', cookie)).json();
  assert.deepEqual(categories.map(({ id }: { id: string }) => id),
    ['agua', 'alimentacao', 'energia', 'lazer', 'moradia', 'transporte', 'outros']);
  const incomeCategories: TransactionCategory[] = await (await get('/categories?movementType=income', cookie)).json();
  assert.deepEqual(incomeCategories.map(({ id }) => id), ['aposentadoria', 'ferias', 'pix-recebido', 'salario', 'outros-entrada']);
  assert(incomeCategories.every(({ kind }) => kind === 'income'));
  assert.equal((await get('/categories?movementType=invalid', cookie)).status(), 400);

  const empty = await (await get('/dashboard', cookie)).json();
  assert.equal(empty.month, '2026-11');
  assert.equal(empty.totalCents, '0');
  assert.deepEqual(empty.expenses, []);
  assert.equal(empty.byDayRange[3].toDay, 30);

  const expense = { amountCents: 12000, occurredOn: '2026-12-31', categoryId: 'alimentacao', description: ' Supermercado ' };
  assert.equal((await post('/transactions', expense, cookie, 'https://outra.test')).status(), 403);
  assert.equal((await post('/transactions', { ...expense, amountCents: 10.5 }, cookie)).status(), 400);
  assert.equal((await post('/transactions', { ...expense, amountCents: 0 }, cookie)).status(), 400);
  assert.equal((await post('/transactions', { ...expense, occurredOn: '2026-02-29' }, cookie)).status(), 400);
  assert.equal((await post('/transactions', { ...expense, categoryId: 'salario' }, cookie)).status(), 422);
  assert.equal((await post('/transactions', { ...expense, categoryId: 'inexistente' }, cookie)).status(), 422);
  assert.equal((await post('/transactions', { ...expense, accountId: 'wrong' }, cookie)).status(), 400);
  assert.equal((await get('/dashboard?month=2026-13', cookie)).status(), 400);

  const requestId = randomBytes(16).toString('hex');
  const saved = await post('/transactions', expense, cookie, origin, requestId);
  assert.equal(saved.status(), 201);
  const created = await saved.json();
  assert.equal(created.description, 'Supermercado');
  const replay = await post('/transactions', expense, cookie, origin, requestId);
  assert.equal(replay.status(), 201);
  assert.deepEqual(await replay.json(), created);
  assert.equal((await post('/transactions', { ...expense, amountCents: 1 }, cookie, origin, requestId)).status(), 409);
  assert.equal((await post('/transactions', { ...expense, amountCents: 1234, occurredOn: '2026-12-01' }, cookie)).status(), 201);
  assert.equal((await post('/transactions', { ...expense, occurredOn: '2027-01-01' }, cookie)).status(), 201);
  assert.equal((await post('/transactions', { ...expense, amountCents: 100 }, second.cookie, origin, requestId)).status(), 201);

  const income = { movementType: 'income', categoryId: 'salario', amountCents: 250000, occurredOn: '2026-12-31' };
  const incomeKey = randomBytes(16).toString('hex');
  const savedIncome = await post('/transactions', income, cookie, origin, incomeKey);
  assert.equal(savedIncome.status(), 201);
  const createdIncome = await savedIncome.json();
  assert.equal(createdIncome.movementType, 'income');
  assert.deepEqual(await (await post('/transactions', income, cookie, origin, incomeKey)).json(), createdIncome);
  assert.equal((await post('/transactions', expense, cookie, origin, incomeKey)).status(), 409);
  assert.equal((await post('/transactions', { ...income, categoryId: 'alimentacao' }, cookie)).status(), 422);
  assert.equal((await post('/transactions', {
    ...income, categoryId: 'pix-recebido', amountCents: 40000, occurredOn: '2027-01-01',
  }, cookie)).status(), 201);
  assert.equal((await post('/transactions', { ...income, amountCents: 1 }, second.cookie)).status(), 201);

  const dashboard = await (await get('/dashboard?month=2026-12', cookie)).json();
  assert.equal(dashboard.totalCents, '13234');
  assert.deepEqual(dashboard.byCategory, [{ id: 'alimentacao', name: 'Alimentação', totalCents: '13234' }]);
  assert.deepEqual(dashboard.byDayRange.map(({ totalCents }: { totalCents: string }) => totalCents), ['1234', '0', '0', '12000']);
  assert.deepEqual(dashboard.expenses.map(({ occurredOn }: { occurredOn: string }) => occurredOn), ['2026-12-31', '2026-12-01']);
  assert.equal((await (await get('/dashboard?month=2026-12', second.cookie)).json()).totalCents, '100');

  const weekly = '/dashboard?period=week&date=2027-01-01';
  const filtered: PeriodSummary = await (await get(`${weekly}&categoryId=salario`, cookie)).json();
  assert.deepEqual([filtered.startDate, filtered.endDate], ['2026-12-28', '2027-01-03']);
  assert.deepEqual(filtered.totals, { incomeCents: '290000', expenseCents: '24000' });
  assert.deepEqual(filtered.transactions, [createdIncome]);
  assert.deepEqual(filtered.byCategory, [{ kind: 'income', id: 'salario', name: 'Salário', totalCents: '250000' }]);
  assert.equal(filtered.byPeriod.length, 7);
  assert.deepEqual(filtered.byPeriod[3], {
    startDate: '2026-12-31', endDate: '2026-12-31', incomeCents: '250000', expenseCents: '0',
  });
  assert.equal(filtered.byPeriod[4].incomeCents, '0');
  const otherSummary: PeriodSummary = await (await get(weekly, second.cookie)).json();
  assert.deepEqual(otherSummary.totals, { incomeCents: '1', expenseCents: '100' });
  assert.equal((await get(`${weekly}&categoryId=inexistente`, cookie)).status(), 422);
  assert.equal((await get('/dashboard?period=day&date=2026-02-29', cookie)).status(), 400);
  assert.equal((await get('/dashboard?period=semester&date=2026-12-01', cookie)).status(), 400);

  const concurrentKey = randomBytes(16).toString('hex');
  const largeExpense = { ...expense, amountCents: MAX_AMOUNT_CENTS, occurredOn: '2028-12-31' };
  const simultaneous = await Promise.all([
    post('/transactions', largeExpense, cookie, origin, concurrentKey),
    post('/transactions', largeExpense, cookie, origin, concurrentKey),
  ]);
  assert.deepEqual(simultaneous.map((result) => result.status()), [201, 201]);
  assert.deepEqual(await simultaneous[0].json(), await simultaneous[1].json());
  const preciseSummary: PeriodSummary = await (await get('/dashboard?period=day&date=2028-12-31', cookie)).json();
  assert.equal(preciseSummary.totals.expenseCents, String(MAX_AMOUNT_CENTS));
  assert.equal(preciseSummary.transactions.length, 1);
  assert.equal(preciseSummary.transactions[0].amountCents, MAX_AMOUNT_CENTS);

  const sqlite = new DatabaseSync(dbPath);
  try {
    const account = sqlite.prepare('SELECT id, name FROM accounts WHERE user_id = ?').get(user.id)!;
    assert.equal(account.name, 'Conta principal');
    assert.equal(sqlite.prepare('SELECT account_id FROM transactions WHERE id = ?').get(created.id)?.account_id, account.id);
    assert.match(String(sqlite.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id)?.password_hash), /^\$argon2id\$/);
    const otherAccount = sqlite.prepare('SELECT id FROM accounts WHERE user_id != ?').get(user.id)!;
    assert.throws(() => sqlite.prepare(
      "INSERT INTO accounts (id, user_id, name, is_default) VALUES ('another', ?, 'Outra conta', 1)",
    ).run(user.id), /UNIQUE constraint/);
    assert.throws(() => sqlite.prepare(
      "INSERT INTO transactions (id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on) VALUES ('wrong-kind', ?, ?, 'salario', 'expense', 1, '2026-12-31')",
    ).run(user.id, account.id), /FOREIGN KEY constraint/);
    assert.throws(() => sqlite.prepare(
      "INSERT INTO transactions (id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on) VALUES ('invalid-amount', ?, ?, 'outros', 'expense', 0, '2026-12-31')",
    ).run(user.id, account.id), /CHECK constraint/);
    assert.throws(() => sqlite.prepare(
      "INSERT INTO transactions (id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on) VALUES ('fractional-amount', ?, ?, 'outros', 'expense', 1.5, '2026-12-31')",
    ).run(user.id, account.id), /CHECK constraint/);
    assert.throws(() => sqlite.prepare(
      "INSERT INTO sessions VALUES ('invalid-session', ?, 1.5)",
    ).run(user.id), /CHECK constraint/);
    const insert = sqlite.prepare(`
      INSERT INTO transactions (id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on)
      VALUES ('external', ?, ?, 'outros', 'expense', 25, '2026-12-31')
    `);
    assert.throws(() => insert.run(user.id, otherAccount.id), /FOREIGN KEY constraint/);
  } finally {
    sqlite.close();
  }
  const reopened = await openSqlite(dbPath);
  try {
    assert.equal((await reopened.listTransactions(user.id, { startDate: '2026-12-01', endDate: '2026-12-31' })).length, 3);
    assert.equal((await reopened.listCategories(user.id)).length, 12);
    const otherUser = await second.response.json();
    const otherAccountId = await reopened.findDefaultAccountId(otherUser.id);
    assert(otherAccountId);
    await assert.rejects(reopened.saveTransaction(user.id, otherAccountId, { ...created, id: 'foreign-account' }, null),
      { code: 'P2003' });
  } finally {
    await reopened.close();
  }

  assert.equal((await post('/auth/logout', {}, cookie)).status(), 204);
  assert.equal((await get('/auth/me', cookie)).status(), 401);
  advanceClock(SESSION_SECONDS);
  assert.equal((await get('/auth/me', second.cookie)).status(), 401);
});

test('investimentos manuais isolam usuários e recalculam caixa e rendimento após correções', async ({ request, localApi }) => {
  const { baseURL, origin } = localApi;
  const query = '?period=month&date=2026-11-20';
  const password = 'uma senha de teste longa';
  async function send(method: string, path: string, cookie?: string, data?: object, key?: string) {
    return request.fetch(baseURL + path, {
      method, data,
      headers: { Origin: origin, ...(cookie && { Cookie: cookie }), ...(key && { 'Idempotency-Key': key }) },
    });
  }
  async function session(email: string) {
    assert.equal((await send('POST', '/auth/register', undefined, { name: 'Pessoa', email, password })).status(), 201);
    const response = await send('POST', '/auth/login', undefined, { email, password });
    assert.equal(response.status(), 200);
    return response.headers()['set-cookie'].split(';')[0];
  }

  assert.equal((await send('GET', '/investments' + query)).status(), 401);
  const owner = await session('owner@example.test');
  const visitor = await session('visitor@example.test');
  const investment = { name: 'CDB de teste', institution: 'Banco X', kind: 'CDB' };
  const position = { valuedOn: '2026-11-30', amountCents: 111000 };
  const created = await send('POST', '/investments', owner, {
    ...investment, initialValuation: { valuedOn: '2026-10-31', amountCents: 100000 },
  });
  assert.equal(created.status(), 201);
  const { id } = await created.json();
  const path = '/investments/' + id;
  assert.equal((await send('GET', path, visitor)).status(), 404);
  assert.equal((await send('POST', path + '/valuations', visitor, position)).status(), 404);
  assert.equal((await send('POST', path + '/valuations', owner, { ...position, valuedOn: '2026-12-01' })).status(), 422);
  const valuationResponse = await send('POST', path + '/valuations', owner, position);
  assert.equal(valuationResponse.status(), 201);
  const valuationId = (await valuationResponse.json()).id;
  assert.equal((await send('POST', path + '/valuations', owner, position)).status(), 409);
  assert.equal((await send('PATCH', path + '/valuations/' + valuationId, owner, {
    ...position, valuedOn: '2026-10-31',
  })).status(), 409);

  for (const [movementType, amountCents, categoryId] of [
    ['income', 250000, 'salario'], ['expense', 12000, 'alimentacao'],
  ]) {
    assert.equal((await send('POST', '/transactions', owner, {
      movementType, amountCents, categoryId, occurredOn: '2026-11-12',
    })).status(), 201);
  }

  const contribution = { kind: 'contribution', amountCents: 20000, occurredOn: '2026-11-08' };
  const contributionKey = 'a'.repeat(32);
  assert.equal((await send('POST', path + '/movements', owner, contribution)).status(), 400);
  assert.equal((await send('POST', path + '/movements', visitor, contribution, contributionKey)).status(), 404);
  const simultaneous = await Promise.all([
    send('POST', path + '/movements', owner, contribution, contributionKey),
    send('POST', path + '/movements', owner, contribution, contributionKey),
  ]);
  assert.deepEqual(simultaneous.map((response) => response.status()), [201, 201]);
  const [original, replay]: InvestmentMovement[] = await Promise.all(simultaneous.map((response) => response.json()));
  assert.deepEqual(original, replay);
  assert.equal((await send('POST', path + '/movements', owner, { ...contribution, amountCents: 1 }, contributionKey)).status(), 409);
  assert.equal((await send('POST', path + '/movements', owner, {
    kind: 'redemption', amountCents: 10000, occurredOn: '2026-11-30',
  }, 'b'.repeat(32))).status(), 201);

  const dashboard: PeriodSummary = await (await send('GET', '/dashboard' + query + '&categoryId=salario', owner)).json();
  assert.deepEqual(dashboard.totals, { incomeCents: '250000', expenseCents: '12000' });
  assert.equal(dashboard.transactions.length, 1);
  assert.deepEqual(dashboard.cashFlow, { contributionCents: '20000', redemptionCents: '10000', netCashChangeCents: '228000' });
  const legacyDashboard = await (await send('GET', '/dashboard?month=2026-11', owner)).json();
  assert.equal(legacyDashboard.totalCents, '12000');
  assert.equal(legacyDashboard.cashFlow, undefined);
  const portfolio: InvestmentPortfolio = await (await send('GET', '/investments' + query, owner)).json();
  assert.deepEqual(portfolio.cashFlow, dashboard.cashFlow);
  assert.equal(portfolio.reportedValueCents, '111000');
  assert.equal(portfolio.investments[0].latestValuation?.valuedOn, position.valuedOn);
  const otherPortfolio: InvestmentPortfolio = await (await send('GET', '/investments' + query, visitor)).json();
  assert.deepEqual(otherPortfolio.investments, []);
  assert.equal(otherPortfolio.cashFlow.netCashChangeCents, '0');
  const history: InvestmentDetails = await (await send('GET', path, owner)).json();
  assert.equal(history.movements.length, 2);
  assert.deepEqual(history.reportedReturn, { fromDate: '2026-10-31', toDate: '2026-11-30', amountCents: '1000' });

  const movementPath = path + '/movements/' + original.id;
  assert.equal((await send('DELETE', movementPath, visitor)).status(), 404);
  assert.equal((await send('PATCH', movementPath, owner, { ...contribution, amountCents: 30000 })).status(), 200);
  const retried = await send('POST', path + '/movements', owner, contribution, contributionKey);
  assert.deepEqual(await retried.json(), original);
  assert.equal((await (await send('GET', '/dashboard' + query, owner)).json()).cashFlow.contributionCents, '30000');
  assert.equal((await send('DELETE', movementPath, owner)).status(), 204);
  assert.equal((await send('POST', path + '/movements', owner, contribution, contributionKey)).status(), 201);
  assert.equal((await (await send('GET', '/dashboard' + query, owner)).json()).cashFlow.contributionCents, '0');

  const valuationPath = path + '/valuations/' + valuationId;
  assert.equal((await send('PATCH', valuationPath, visitor, position)).status(), 404);
  assert.equal((await send('PATCH', valuationPath, owner, { ...position, amountCents: 0 })).status(), 200);
  const closed: InvestmentDetails = await (await send('GET', path, owner)).json();
  assert.equal(closed.valuations[0].amountCents, 0);
  assert.equal(closed.reportedReturn?.amountCents, '-90000');
  assert.equal((await send('DELETE', valuationPath, owner)).status(), 204);
  assert.equal((await (await send('GET', path, owner)).json()).reportedReturn, null);
});

for (const version of [1, 2]) {
  test(`adoção Prisma da versão ${version} mantém usuários, sessões e lançamentos`, async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara migration-'));
    const dbPath = join(directory, 'legacy.sqlite');
    try {
      const legacy = new DatabaseSync(dbPath);
      try {
        legacy.exec(readFileSync(new URL('./fixtures/legacy-001.sql', import.meta.url), 'utf8'));
        legacy.exec(`
          CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY) STRICT;
          INSERT INTO schema_migrations VALUES (1);
          INSERT INTO users VALUES ('ana', 'Ana', 'ana@example.test', 'hash');
          INSERT INTO accounts (id, user_id, name, is_default) VALUES ('conta', 'ana', 'Conta principal', 1);
          INSERT INTO sessions VALUES ('session-1', 'ana', 4000000000);
          INSERT INTO transactions (id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on)
          VALUES ('despesa-1', 'ana', 'conta', 'outros', 'expense', 12000, '2026-12-01'),
                 ('entrada-1', 'ana', 'conta', 'salario', 'income', 99999999999999, '2026-12-02');
        `);
        if (version === 2) {
          legacy.exec(readFileSync(new URL('./fixtures/legacy-002.sql', import.meta.url), 'utf8'));
          legacy.exec('INSERT INTO schema_migrations VALUES (2)');
        }
      } finally {
        legacy.close();
      }

      for (let reopening = 0; reopening < 2; reopening += 1) {
        const db = await openSqlite(dbPath);
        try {
          assert.equal((await db.listCategories('ana')).length, 12);
          assert.equal((await db.findCategory('outros', 'ana'))?.kind, 'expense');
          assert.equal((await db.findCategory('outros-entrada', 'ana'))?.kind, 'income');
          assert.equal((await db.findSessionUser('session-1', 'ana', 3999999999))?.email, 'ana@example.test');
          assert.equal(await db.findSessionUser('session-1', 'ana', 4000000000), undefined);
          const [income, expense] = await db.listTransactions('ana', { startDate: '2026-12-01', endDate: '2026-12-31' });
          assert.deepEqual([expense.id, expense.amountCents, expense.movementType], ['despesa-1', 12000, 'expense']);
          assert.deepEqual([income.id, income.amountCents, income.movementType], ['entrada-1', MAX_AMOUNT_CENTS, 'income']);
          assert.deepEqual(await db.listInvestments('ana'), []);
        } finally {
          await db.close();
        }
      }
      const migrated = new DatabaseSync(dbPath, { readOnly: true });
      try {
        const history = migrated.prepare('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name').all();
        assert.deepEqual(history.map(({ migration_name }) => migration_name),
          ['001_initial', '002_income_categories', '003_align_prisma_types', '004_manual_investments', '005_open_finance_card_links',
            '006_repair_card_expense_links', '007_bank_connections', '008_bank_origins', '009_custom_categories']);
      } finally {
        migrated.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}

test('repara banco com a migration 005 registrada e a tabela de vínculos ausente', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'clara-card-repair-'));
  const dbPath = join(directory, 'repair.sqlite');
  try {
    const db = await openSqlite(dbPath);
    try {
      await db.createUserWithDefaultAccount({ id: 'ana', name: 'Ana', email: 'ana@example.test' }, 'hash', 'conta');
      await db.saveTransaction('ana', 'conta', {
        id: 'despesa-1', movementType: 'expense', amountCents: 12000, occurredOn: '2026-12-01',
        description: null, category: { id: 'outros', name: 'Outros' },
      }, null);
    } finally {
      await db.close();
    }

    const broken = new DatabaseSync(dbPath);
    try {
      broken.exec(`
        DROP TABLE card_expense_links;
        DROP INDEX transactions_user_id_id_key;
        DELETE FROM _prisma_migrations WHERE migration_name = '006_repair_card_expense_links';
      `);
    } finally {
      broken.close();
    }

    const repaired = await openSqlite(dbPath);
    try {
      const activity = await repaired.readPeriodActivity('ana', { startDate: '2026-12-01', endDate: '2026-12-31' });
      assert.deepEqual(activity.transactions.map(({ id, amountCents }) => [id, amountCents]), [['despesa-1', 12000]]);
      assert.deepEqual(await repaired.cardLinks('ana', 'item', [{
        userId: 'ana', itemId: 'item', cardId: 'cartao', sourceKey: 'pluggy:compra', externalId: 'compra',
      }]), []);
    } finally {
      await repaired.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('categorias personalizadas isolam usuários, preservam histórico e permitem ocultar padrões', async ({ request, localApi }) => {
  const { baseURL: api, origin } = localApi;
  const password = 'uma senha de teste longa';
  async function login(email: string, name: string) {
    assert.equal((await request.post(`${api}/auth/register`, {
      headers: { Origin: origin }, data: { name, email, password },
    })).status(), 201);
    const res = await request.post(`${api}/auth/login`, {
      headers: { Origin: origin }, data: { email, password },
    });
    assert.equal(res.status(), 200);
    return { Origin: origin, Cookie: res.headers()['set-cookie'].split(';')[0] };
  }
  const alice = await login('alice-cat@example.test', 'Alice');
  const bob = await login('bob-cat@example.test', 'Bob');

  const createdRes = await request.post(`${api}/categories`, {
    headers: alice, data: { name: 'Pets', kind: 'expense' },
  });
  assert.equal(createdRes.status(), 201);
  const pets = await createdRes.json();
  assert.equal(pets.name, 'Pets');
  assert.equal(pets.kind, 'expense');
  assert.equal(pets.custom, true);

  assert.equal((await request.post(`${api}/categories`, {
    headers: alice, data: { name: 'pets', kind: 'expense' },
  })).status(), 409);

  const bobList = await (await request.get(`${api}/categories?movementType=expense`, { headers: bob })).json();
  assert(!bobList.some((c: { id: string }) => c.id === pets.id));
  assert.equal((await request.delete(`${api}/categories/${pets.id}`, { headers: bob })).status(), 404);

  assert.equal((await request.post(`${api}/transactions`, {
    headers: alice,
    data: { movementType: 'expense', amountCents: 3500, occurredOn: '2026-12-10', categoryId: pets.id, description: 'Ração' },
  })).status(), 201);

  assert.equal((await request.delete(`${api}/categories/${pets.id}`, { headers: alice })).status(), 204);
  const aliceAfter = await (await request.get(`${api}/categories?movementType=expense`, { headers: alice })).json();
  assert(!aliceAfter.some((c: { id: string }) => c.id === pets.id));

  const summary = await (await request.get(`${api}/dashboard?period=month&date=2026-12-10`, { headers: alice })).json();
  assert.equal(summary.totals.expenseCents, '3500');
  assert.equal(summary.transactions[0].category.name, 'Pets');

  assert.equal((await request.delete(`${api}/categories/agua`, { headers: alice })).status(), 204);
  const aliceExpense = await (await request.get(`${api}/categories?movementType=expense`, { headers: alice })).json();
  const bobExpense = await (await request.get(`${api}/categories?movementType=expense`, { headers: bob })).json();
  assert(!aliceExpense.some((c: { id: string }) => c.id === 'agua'));
  assert(bobExpense.some((c: { id: string }) => c.id === 'agua'));

  const restored = await request.post(`${api}/categories`, {
    headers: alice, data: { name: 'Água', kind: 'expense' },
  });
  assert.equal(restored.status(), 201);
  assert.equal((await restored.json()).id, 'agua');
});
