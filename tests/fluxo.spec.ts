/**
 * Propósito: Verifica acesso, entradas, despesas, navegação por período e filtro no navegador.
 * Fluxo: Na integração, usa Playwright para exercitar a interface, a API e a persistência.
 */

import { expect, test } from '@playwright/test';

test('registra entrada e despesa e verifica os filtros no painel', async ({ page }, testInfo) => {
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
  const empty = page.getByRole('heading', { name: 'Nenhum lançamento neste período' });
  await expect(empty).toBeVisible();

  const launch = page.getByRole('button', { name: 'Novo lançamento' });
  await launch.click();
  const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
  const amount = dialog.getByLabel('Valor');
  const kind = dialog.getByLabel('Tipo de lançamento');
  const category = dialog.getByLabel('Categoria', { exact: true });
  await expect(amount).toBeFocused();
  await expect(kind).toHaveValue('expense');
  if (testInfo.project.name === 'desktop') {
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(launch).toBeFocused();
    await launch.click();
  }
  await amount.fill('120,00');
  await dialog.getByLabel('Data').fill('2025-12-31');
  await category.selectOption('alimentacao');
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
  const expenses = page.getByRole('region', { name: 'Despesas', exact: true });
  const income = page.getByRole('region', { name: 'Entradas', exact: true });
  const movements = page.getByRole('region', { name: 'Movimentação do período' });
  const categories = page.getByRole('region', { name: 'Lançamentos por categoria' });
  const list = page.getByRole('region', { name: 'Lançamentos do período' });
  const filter = page.getByLabel('Filtrar por categoria');
  await expect(expenses).toContainText(money);
  await expect(movements.locator('.movement-bar.income')).toHaveCount(0);
  await expect(movements.locator('.movement-bar.expense')).toHaveCount(1);
  const expenseColor = await movements.locator('.movement-bar.expense').evaluate((bar) => getComputedStyle(bar).fill);
  await expect(expenses).toHaveCSS('background-color', expenseColor);
  await expect(expenses.getByRole('heading')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(expenses.locator('strong')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(movements).toContainText(money);
  await expect(categories).toContainText(money);
  await expect(list).toContainText('Supermercado');
  await expect(list.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Próximo período' }).click();
  await expect(empty).toBeVisible();
  await page.getByRole('button', { name: 'Período anterior' }).click();
  await expect(page.getByText('Supermercado')).toBeVisible();

  await filter.selectOption('alimentacao');
  await launch.click();
  await category.selectOption('alimentacao');
  await kind.selectOption('income');
  await expect(category).toHaveValue('');
  await expect(category.locator('option[value="alimentacao"]')).toHaveCount(0);
  await category.selectOption('pix-recebido');
  await dialog.getByLabel('Data').fill('2025-12-31');
  await amount.fill('250,00');
  await dialog.getByLabel('Descrição (opcional)').fill('Reembolso do jantar');
  await dialog.getByRole('button', { name: 'Salvar lançamento' }).click();

  const incoming = /R\$\s*250,00/;
  await expect(page.getByRole('status').filter({ hasText: 'Entrada registrada.' })).toBeVisible();
  await expect(filter).toHaveValue('');
  await expect(list).toContainText('Reembolso do jantar');
  await expect(list).toContainText('Supermercado');
  await expect(income).toContainText(incoming);
  await expect(expenses).toContainText(money);

  await filter.selectOption('pix-recebido');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Reembolso do jantar');
  await expect(list).not.toContainText('Supermercado');
  await expect(movements).toContainText(incoming);
  await expect(movements).not.toContainText(money);
  await expect(movements.locator('.movement-bar.income')).toHaveCount(1);
  await expect(movements.locator('.movement-bar.expense')).toHaveCount(0);
  await expect(categories).toContainText('Pix recebido');
  await expect(categories).not.toContainText('Alimentação');
  await expect(expenses).toContainText(money);
  await expect(income).toContainText(incoming);

  const table = movements.getByRole('table');
  for (const [period, rows] of [['Dia', 1], ['Semana', 7], ['Mês', 4], ['Ano', 12]] as const) {
    const button = page.getByRole('button', { name: period, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(table.getByRole('row')).toHaveCount(rows + 1);
    await expect(list).toContainText('Reembolso do jantar');
    await expect(filter).toHaveValue('pix-recebido');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await filter.selectOption('salario');
  await expect(page.getByRole('heading', { name: 'Nenhum lançamento nesta categoria e período' })).toBeVisible();
  await expect(expenses).toContainText(money);
  await expect(income).toContainText(incoming);
  await filter.selectOption('');
  await expect(list.getByRole('listitem')).toHaveCount(2);

  const openPicker = page.getByRole('button', { name: /^Escolher período/ });
  const picker = page.getByRole('form', { name: 'Escolher período' });
  const apply = picker.getByRole('button', { name: 'Aplicar período' });
  await openPicker.click();
  await picker.getByLabel('Ano').fill('2020');
  await apply.click();
  await expect(empty).toBeVisible();
  await expect(openPicker).toHaveAccessibleName('Escolher período: 2020');

  await page.getByRole('button', { name: 'Mês', exact: true }).click();
  await openPicker.click();
  await expect(picker.getByLabel('Mês').getByRole('option')).toHaveCount(12);
  await picker.getByLabel('Ano').fill('2025');
  await picker.getByLabel('Mês').selectOption('12');
  await apply.click();
  await expect(list.getByRole('listitem')).toHaveCount(2);

  for (const [group, label] of [['Semana', 'Data na semana'], ['Dia', 'Data']] as const) {
    await page.getByRole('button', { name: group, exact: true }).click();
    await openPicker.click();
    await picker.getByLabel(label).fill('2025-12-31');
    await apply.click();
    await expect(list.getByRole('listitem')).toHaveCount(2);
  }

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entre na sua conta' })).toBeVisible();
  await page.goto('/visao-geral');
  await expect(page).toHaveURL(/\/entrar$/);
});
