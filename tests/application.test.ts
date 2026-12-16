/**
 * Propósito: Verifica as regras de cadastro, sessão, despesas e resumo mensal.
 * Fluxo: Na suíte unitária, aciona os casos de uso com portas de teste e relógio fixo.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createApplication, SESSION_SECONDS } from '../server/application.js';
import type { AccessTokens, Passwords, Persistence } from '../server/application.js';
import { MAX_AMOUNT_CENTS } from '../shared/contracts.js';
import type { Expense, NewExpense, User } from '../shared/contracts.js';

const user: User = { id: 'user-1', name: 'Ana', email: 'ana@example.test' };
const category = { id: 'alimentacao', name: 'Alimentação' };
const clock = () => new Date('2024-03-01T02:00:00Z');
const password = 'uma senha de teste longa';
const input: NewExpense = { amountCents: 12000, categoryId: category.id, occurredOn: '2024-02-29' };
const original: Expense = {
  id: 'expense-1', amountCents: input.amountCents, occurredOn: input.occurredOn, category, description: null,
};

/** Interrompe o teste se o caso de uso chamar uma dependência fora do cenário. */
const unexpected = () => assert.fail('Chamada inesperada a uma porta da aplicação');

/**
 * Cria os casos de uso com portas isoladas e falha para operações não previstas pelo cenário.
 * @param overrides Operações das portas necessárias para o cenário em execução.
 * @returns Aplicação com relógio fixo e dependências de teste.
 */
function applicationFor(overrides: {
  db?: Partial<Persistence>;
  passwords?: Partial<Passwords>;
  tokens?: Partial<AccessTokens>;
}) {
  return createApplication({
    createUserWithDefaultAccount: unexpected,
    findCredentials: unexpected,
    createSession: unexpected,
    findSessionUser: unexpected,
    revokeSession: unexpected,
    listExpenseCategories: unexpected,
    findExpenseCategory: unexpected,
    findDefaultAccountId: unexpected,
    saveExpense: unexpected,
    listMonthExpenses: unexpected,
    ...overrides.db,
  }, {
    hash: unexpected,
    verify: unexpected,
    ...overrides.passwords,
  }, {
    sign: unexpected,
    verify: unexpected,
    ...overrides.tokens,
  }, clock);
}

test('cadastro normaliza o e-mail e envia apenas o hash à persistência', async () => {
  const application = applicationFor({
    db: {
      createUserWithDefaultAccount(newUser, hash, accountId) {
        assert.equal(newUser.email, user.email);
        assert.equal(hash, 'hash-de-teste');
        assert.notEqual(accountId, newUser.id);
        return true;
      },
    },
    passwords: {
      async hash(value) {
        assert.equal(value, password);
        return 'hash-de-teste';
      },
    },
  });

  const registered = await application.register({ name: user.name, email: ' Ana@EXAMPLE.test ', password });
  assert.deepEqual(registered, { id: registered.id, name: user.name, email: user.email });
});

test('login usa o mesmo prazo de expiração na assinatura e na persistência', async () => {
  const now = clock().getTime() / 1000;
  const expiration = now + SESSION_SECONDS;
  let sessionId: string | undefined;
  const application = applicationFor({
    db: {
      findCredentials(email) {
        assert.equal(email, user.email);
        return { user, passwordHash: 'hash-de-teste' };
      },
      createSession(id, userId, expiresAt, issuedAt) {
        assert(sessionId);
        assert.deepEqual([id, userId, expiresAt, issuedAt], [sessionId, user.id, expiration, now]);
      },
    },
    passwords: {
      async verify(hash, suppliedPassword) {
        assert.deepEqual([hash, suppliedPassword], ['hash-de-teste', password]);
        return true;
      },
    },
    tokens: {
      async sign(session, issuedAt) {
        sessionId = session.id;
        assert.deepEqual([session.userId, session.expiresAt, issuedAt], [user.id, expiration, now]);
        return 'jwt-de-teste';
      },
    },
  });
  assert.deepEqual(await application.login({ email: ' ANA@example.test ', password }), { user, token: 'jwt-de-teste' });
});

test('autenticação rejeita token válido cuja sessão já foi revogada', async () => {
  const application = applicationFor({
    db: { findSessionUser: () => undefined },
    tokens: { verify: async () => ({ id: 'sessao-revogada', userId: user.id }) },
  });

  await assert.rejects(application.authenticate('jwt-de-teste'), { code: 'unauthorized' });
});

test('lançamento com categoria desconhecida termina antes de consultar a conta', () => {
  const application = applicationFor({ db: { findExpenseCategory: () => undefined } });

  assert.throws(() => application.createExpense(user.id, input, null), { code: 'invalid_category' });
});

test('reenvio idêntico devolve a despesa original e outros valores geram conflito', () => {
  const requestId = 'a'.repeat(32);
  const application = applicationFor({
    db: {
      findExpenseCategory: () => category,
      findDefaultAccountId: () => 'conta-principal',
      saveExpense(owner, account, _expense, key) {
        assert.deepEqual([owner, account, key], [user.id, 'conta-principal', requestId]);
        return original;
      },
    },
  });

  assert.equal(application.createExpense(user.id, input, requestId), original);
  assert.throws(() => application.createExpense(user.id, { ...input, amountCents: 1 }, requestId),
    { code: 'request_conflict' });
});

test('resumo usa o mês de São Paulo, inclui o dia bissexto e conserva centavos em somas grandes', () => {
  const expense = { ...original, amountCents: MAX_AMOUNT_CENTS };
  const expenses = Array.from({ length: 100 }, (_, index) => ({ ...expense, id: String(index) }));
  expenses[0].amountCents -= 1;
  const expectedTotal = String(BigInt(MAX_AMOUNT_CENTS) * 100n - 1n);
  const application = applicationFor({
    db: {
      listMonthExpenses(userId, month) {
        assert.deepEqual([userId, month], [user.id, '2024-02']);
        return expenses;
      },
    },
  });

  const dashboard = application.dashboard(user.id);
  assert.equal(dashboard.totalCents, expectedTotal);
  assert.deepEqual(dashboard.byCategory, [{ ...category, totalCents: expectedTotal }]);
  assert.deepEqual(dashboard.byDayRange.at(-1), { fromDay: 22, toDay: 29, totalCents: expectedTotal });
});
