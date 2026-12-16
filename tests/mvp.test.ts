import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { decodeJwt, SignJWT } from 'jose';
import { createApplication, SESSION_SECONDS } from '../server/application.js';
import { createHttpApp } from '../server/http.js';
import { createAccessTokens, createPasswords } from '../server/security.js';
import { openSqlite } from '../server/sqlite.js';
import { formatMoney, readMoney } from '../web/src/format.js';

test('cadastro, JWT, despesas, resumo mensal e persistência', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'clara-test-'));
  const dbPath = join(directory, 'test.sqlite');
  const db = openSqlite(dbPath);
  const signingKey = randomBytes(32);
  const tokens = createAccessTokens(signingKey);
  const password = 'uma senha de teste longa';
  const origin = 'https://clara.test';
  let date = new Date('2026-12-01T01:00:00Z');
  const application = createApplication(db, await createPasswords(), tokens, () => date);
  const server = createHttpApp(application, { appOrigin: origin }).listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api`;

  function get(path: string, cookie?: string) {
    return fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} });
  }
  function post(path: string, body: object, cookie?: string, originHeader = origin, requestId?: string) {
    return fetch(base + path, {
      method: 'POST',
      headers: {
        Origin: originHeader, 'Content-Type': 'application/json',
        ...(cookie && { Cookie: cookie }), ...(requestId && { 'Idempotency-Key': requestId }),
      },
      body: JSON.stringify(body),
    });
  }
  function cookieFrom(response: Response) {
    const header = response.headers.get('set-cookie');
    assert(header);
    return header.split(';')[0];
  }
  async function login(email: string) {
    const response = await post('/auth/login', { email, password });
    assert.equal(response.status, 200);
    return { response, cookie: cookieFrom(response) };
  }

  const signup = { name: 'Ana Silva', email: '  Ana@Example.test ', password };
  const creation = await post('/auth/register', signup);
  assert.equal(creation.status, 201);
  const user = await creation.json();
  assert.equal(user.email, 'ana@example.test');
  assert.deepEqual(Object.keys(user).sort(), ['email', 'id', 'name']);
  assert.equal((await post('/auth/register', { ...signup, email: user.email })).status, 409);
  assert.equal((await post('/auth/register', { ...signup, email: 'bruna@example.test' })).status, 201);
  assert.equal((await get('/dashboard')).status, 401);

  const missing = await post('/auth/login', { email: 'missing@example.test', password });
  const wrong = await post('/auth/login', { email: user.email, password: 'senha incorreta' });
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), await wrong.json());

  const { response, cookie } = await login(' ANA@EXAMPLE.TEST ');
  const cookieHeader = response.headers.get('set-cookie')!;
  assert.match(cookieHeader, /__Host-clara_session=.*; Max-Age=3600; Path=\//);
  assert.match(cookieHeader, /; HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await get('/auth/me', cookie)).status, 200);
  assert.equal((await get('/auth/me', cookie + 'x')).status, 401);
  const claims = decodeJwt(cookie.slice(cookie.indexOf('=') + 1));
  const badAudience = await new SignJWT(claims)
    .setAudience('another-app')
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .sign(signingKey);
  assert.equal((await get('/auth/me', `__Host-clara_session=${badAudience}`)).status, 401);

  const second = await login('bruna@example.test');
  const categories = await (await get('/categories', cookie)).json();
  assert.deepEqual(categories.map(({ id }: { id: string }) => id),
    ['agua', 'alimentacao', 'energia', 'lazer', 'moradia', 'transporte', 'outros']);

  const empty = await (await get('/dashboard', cookie)).json();
  assert.equal(empty.month, '2026-11');
  assert.equal(empty.totalCents, '0');
  assert.deepEqual(empty.expenses, []);
  assert.equal(empty.byDayRange[3].toDay, 30);

  const expense = { amountCents: 12000, occurredOn: '2026-12-31', categoryId: 'alimentacao', description: ' Supermercado ' };
  assert.equal((await post('/transactions', expense, cookie, 'https://outra.test')).status, 403);
  assert.equal((await post('/transactions', { ...expense, amountCents: 10.5 }, cookie)).status, 400);
  assert.equal((await post('/transactions', { ...expense, amountCents: 0 }, cookie)).status, 400);
  assert.equal((await post('/transactions', { ...expense, occurredOn: '2026-02-29' }, cookie)).status, 400);
  assert.equal((await post('/transactions', { ...expense, categoryId: 'salario' }, cookie)).status, 422);
  assert.equal((await post('/transactions', { ...expense, categoryId: 'inexistente' }, cookie)).status, 422);
  assert.equal((await post('/transactions', { ...expense, accountId: 'wrong' }, cookie)).status, 400);
  assert.equal((await get('/dashboard?month=2026-13', cookie)).status, 400);

  const requestId = randomBytes(16).toString('hex');
  const saved = await post('/transactions', expense, cookie, origin, requestId);
  assert.equal(saved.status, 201);
  const created = await saved.json();
  assert.equal(created.description, 'Supermercado');
  const replay = await post('/transactions', expense, cookie, origin, requestId);
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), created);
  assert.equal((await post('/transactions', { ...expense, amountCents: 1 }, cookie, origin, requestId)).status, 409);
  assert.equal((await post('/transactions', { ...expense, amountCents: 1234, occurredOn: '2026-12-01' }, cookie)).status, 201);
  assert.equal((await post('/transactions', { ...expense, occurredOn: '2027-01-01' }, cookie)).status, 201);
  assert.equal((await post('/transactions', { ...expense, amountCents: 100 }, second.cookie, origin, requestId)).status, 201);

  const dashboard = await (await get('/dashboard?month=2026-12', cookie)).json();
  assert.equal(dashboard.totalCents, '13234');
  assert.deepEqual(dashboard.byCategory, [{ id: 'alimentacao', name: 'Alimentação', totalCents: '13234' }]);
  assert.deepEqual(dashboard.byDayRange.map(({ totalCents }: { totalCents: string }) => totalCents), ['1234', '0', '0', '12000']);
  assert.deepEqual(dashboard.expenses.map(({ occurredOn }: { occurredOn: string }) => occurredOn), ['2026-12-31', '2026-12-01']);
  assert.equal((await (await get('/dashboard?month=2026-12', second.cookie)).json()).totalCents, '100');

  const sqlite = new DatabaseSync(dbPath);
  try {
    const account = sqlite.prepare('SELECT id, name FROM accounts WHERE user_id = ?').get(user.id)!;
    assert.equal(account.name, 'Conta principal');
    assert.equal(sqlite.prepare('SELECT account_id FROM transactions WHERE id = ?').get(created.id)?.account_id, account.id);
    assert.match(String(sqlite.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id)?.password_hash), /^\$argon2id\$/);
    const otherAccount = sqlite.prepare('SELECT id FROM accounts WHERE user_id != ?').get(user.id)!;
    const insert = sqlite.prepare(`
      INSERT INTO transactions (id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on)
      VALUES ('external', ?, ?, 'outros', 'expense', 25, '2026-12-31')
    `);
    assert.throws(() => insert.run(user.id, otherAccount.id), /FOREIGN KEY constraint/);
  } finally {
    sqlite.close();
  }
  const reopened = openSqlite(dbPath);
  try {
    assert.equal(reopened.listMonthExpenses(user.id, '2026-12').length, 2);
    assert.equal(reopened.listExpenseCategories().length, 7);
  } finally {
    reopened.close();
  }

  assert.equal((await post('/auth/logout', {}, cookie)).status, 204);
  assert.equal((await get('/auth/me', cookie)).status, 401);
  date = new Date(date.getTime() + SESSION_SECONDS * 1000);
  assert.equal((await get('/auth/me', second.cookie)).status, 401);
});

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
