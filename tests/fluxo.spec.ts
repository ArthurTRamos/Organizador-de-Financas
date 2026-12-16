/**
 * Propósito: Verifica o fluxo de cadastro, login, despesa e consulta mensal no navegador.
 * Fluxo: Na integração, usa Playwright para exercitar a interface, a API e a persistência.
 */

import { expect, test } from '@playwright/test';

test('cria conta, entra, lança despesa de outro mês e confere painel', async ({ page }, testInfo) => {
  const email = `teste-${testInfo.project.name}@example.test`;
  const money = /R\$\s*120,00/;
  const password = 'uma senha de teste longa';
  await page.goto('/');
  await page.getByRole('link', { name: 'Criar conta' }).click();
  await page.getByLabel('Nome completo').fill('Ana Silva');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel(/^Senha/).fill(password);
  await page.getByLabel('Confirme a senha').fill('senha diferente');
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page.getByText('As senhas precisam ser iguais.')).toBeVisible();
  await page.getByLabel('Confirme a senha').fill(password);
  await page.getByRole('button', { name: 'Criar conta' }).click();

  await expect(page.getByText('Conta criada. Entre para continuar.')).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveValue(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Nenhuma despesa neste mês' })).toBeVisible();

  const launch = page.getByRole('button', { name: 'Novo lançamento' });
  await launch.click();
  const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
  const amount = dialog.getByLabel('Valor');
  await expect(amount).toBeFocused();
  if (testInfo.project.name === 'desktop') {
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(launch).toBeFocused();
    await launch.click();
  }
  await amount.fill('120,00');
  await dialog.getByLabel('Data').fill('2025-12-31');
  await dialog.getByLabel('Categoria').selectOption('alimentacao');
  await dialog.getByLabel('Descrição (opcional)').fill('Supermercado');
  if (testInfo.project.name === 'desktop') {
    // O servidor grava a despesa antes de o teste simular a perda da resposta.
    await page.route('**/api/transactions', async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.abort();
    }, { times: 1 });
    await dialog.getByRole('button', { name: 'Salvar lançamento' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Não foi possível conectar');
    await expect(amount).toHaveValue('120,00');
  }
  await dialog.getByRole('button', { name: 'Salvar lançamento' }).click();

  await expect(dialog).not.toBeVisible();
  await expect(launch).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Despesa registrada.' })).toBeVisible();
  await expect(page.getByText(/^dezembro de 2025$/i)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Despesas do mês', exact: true })).toContainText(money);
  await expect(page.getByRole('region', { name: 'Movimentação do mês' })).toContainText(money);
  await expect(page.getByRole('region', { name: 'Despesas por categoria' })).toContainText(money);
  await expect(page.getByRole('region', { name: 'Lançamentos do mês' })).toContainText('Supermercado');
  await expect(page.getByRole('region', { name: 'Lançamentos do mês' }).getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await expect(page.getByRole('heading', { name: 'Nenhuma despesa neste mês' })).toBeVisible();
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.getByText('Supermercado')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entre na sua conta' })).toBeVisible();
  await page.goto('/visao-geral');
  await expect(page).toHaveURL(/\/entrar$/);
});
