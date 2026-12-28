import { expect, test } from '@playwright/test';

test('cadastra aplicação e reflete movimentos corrigidos na Visão geral', async ({ page, request, baseURL }, testInfo) => {
  const email = `investimentos-${testInfo.project.name}@example.test`;
  const password = 'uma senha de teste longa';
  const registered = await request.post('/api/auth/register', {
    headers: { Origin: baseURL! }, data: { name: 'Ana Silva', email, password },
  });
  expect(registered.status()).toBe(201);

  await page.goto('/investimentos');
  await expect(page).toHaveURL(/\/entrar$/);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('link', { name: 'Investimentos' }).click();
  await page.getByRole('button', { name: 'Ano', exact: true }).click();
  await page.getByRole('button', { name: /Escolher período/ }).click();
  await page.getByLabel('Ano', { exact: true }).fill('2025');
  await page.getByRole('button', { name: 'Aplicar período' }).click();

  await page.getByRole('button', { name: 'Nova aplicação' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome da aplicação').fill('CDB Reserva');
  await dialog.getByLabel('Instituição').fill('Banco X');
  await dialog.getByLabel('Tipo').fill('CDB');
  await dialog.getByLabel('Informar posição inicial').check();
  await dialog.getByLabel('Valor').fill('1.000,00');
  await dialog.getByLabel('Data').fill('2025-10-31');
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Aplicação cadastrada.' })).toBeVisible();
  await page.getByRole('link', { name: 'CDB Reserva' }).click();
  await expect(page.getByText('Rendimento indisponível')).toBeVisible();

  await page.getByRole('button', { name: 'Registrar aporte' }).click();
  await dialog.getByLabel('Valor').fill('200,00');
  await dialog.getByLabel('Data').fill('2025-11-08');
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(dialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Atualizar posição' }).click();
  await dialog.getByLabel('Valor').fill('1.210,00');
  await dialog.getByLabel('Data').fill('2025-11-30');
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
  const reportedReturn = page.getByRole('region', { name: 'Rendimento entre posições' });
  await expect(reportedReturn).toContainText(/R\$\s*10,00/);

  const movements = page.getByRole('region', { name: 'Aportes e resgates' });
  await movements.getByRole('button', { name: 'Editar' }).click();
  await dialog.getByLabel('Valor').fill('220,00');
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(reportedReturn).toContainText(/−R\$\s*10,00/);
  await page.getByRole('link', { name: 'Voltar à carteira' }).click();
  await expect(page.getByRole('region', { name: 'Fluxo de caixa do período' })).toContainText(/−R\$\s*220,00/);

  await page.getByRole('link', { name: 'Visão geral', exact: true }).click();
  const cashFlow = page.getByRole('region', { name: 'Fluxo de caixa do período' });
  await expect(cashFlow).toContainText(/−R\$\s*220,00/);
  await expect(page.getByRole('region', { name: 'Despesas', exact: true })).toContainText(/R\$\s*0,00/);

  await page.getByRole('link', { name: 'Investimentos' }).click();
  await page.getByRole('link', { name: 'CDB Reserva' }).click();
  await movements.getByRole('button', { name: 'Excluir' }).click();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(movements).toContainText(/R\$\s*220,00/);
  await movements.getByRole('button', { name: 'Excluir' }).click();
  await dialog.getByRole('button', { name: 'Confirmar exclusão' }).click();
  await expect(movements).toContainText('Nenhum movimento registrado.');
  await page.getByRole('link', { name: 'Visão geral', exact: true }).click();
  await expect(cashFlow).toContainText(/Variação de caixa no períodoR\$\s*0,00/);
});
