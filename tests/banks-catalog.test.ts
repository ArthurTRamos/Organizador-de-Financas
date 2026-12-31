import assert from 'node:assert/strict';
import test from 'node:test';
import { matchBankByName, resolveBankDisplay } from '../shared/banks.js';

test('reconhece bancos brasileiros por nome ou alias e ignora agregadores', () => {
  assert.equal(matchBankByName('Itaú Unibanco S.A.')?.key, 'itau');
  assert.equal(matchBankByName('Banco do Brasil')?.key, 'banco-do-brasil');
  assert.equal(matchBankByName('Nu Pagamentos')?.key, 'nubank');
  assert.equal(matchBankByName('Caixa Econômica')?.key, 'caixa');
  assert.equal(matchBankByName('XP Investimentos')?.key, 'xp');
  assert.equal(matchBankByName('MeuPluggy'), undefined);
  assert.equal(matchBankByName('Banco de teste'), undefined);
});

test('prioriza o bankKey explícito sobre o nome vindo do conector', () => {
  assert.deepEqual(resolveBankDisplay('MeuPluggy', 'nubank').displayName, 'Nubank');
  assert.equal(resolveBankDisplay('MeuPluggy', 'nubank').bankKey, 'nubank');
  assert.deepEqual(resolveBankDisplay('MeuPluggy', null), { bankKey: null, displayName: 'MeuPluggy' });
  assert.equal(resolveBankDisplay('Inter', null).bankKey, 'inter');
});
