import { expect } from '@playwright/test';
import { test, ownerEmail, password } from './open-finance-fixture.js';

test('mostra o cartão e a carteira conectada e confirma uma compra categorizada', async ({ page, finance }) => {
  await page.goto(finance.url + '/entrar');
  await page.getByLabel('E-mail').fill(ownerEmail);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  const connected = page.getByRole('region', { name: 'Dados conectados' });
  await expect(connected).toContainText('Conta conectada');
  await expect(connected).toContainText('Pagamento de fatura');
  const purchase = connected.getByRole('listitem').filter({ hasText: 'Compra Padaria' });
  await purchase.getByRole('button', { name: 'Confirmar como despesa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirmar compra' });
  await dialog.getByLabel('Categoria').selectOption('alimentacao');
  await dialog.getByRole('button', { name: 'Confirmar despesa' }).click();
  await expect(purchase).toContainText('Despesa confirmada');
  await expect(page.getByRole('region', { name: 'Despesas', exact: true })).toContainText(/42,25/);
  await expect(page.getByRole('region', { name: 'Fluxo de caixa do período' })).toContainText(/Variação de caixa no períodoR\$\s*0,00/);

  await page.getByRole('link', { name: 'Ver aplicações conectadas' }).click();
  const investments = page.getByRole('region', { name: 'Aplicações conectadas' });
  await expect(investments).toContainText('CDB conectado');
  await expect(investments).toContainText('Fundo conectado');
  await expect(page.getByRole('heading', { name: 'Aplicações manuais' })).toBeVisible();

  await page.getByRole('link', { name: 'Bancos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bancos', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conexões' })).toContainText('Banco de teste');
  await page.getByRole('button', { name: 'Desconectar', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('O acesso a esta conexão será revogado');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('region', { name: 'Conexões' })).toContainText('Banco de teste');

  await page.getByRole('button', { name: 'Importar conexão existente' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Importar conexão existente' });
  await importDialog.getByLabel('Item ID').fill(finance.importItemId);
  await importDialog.getByRole('button', { name: 'Conferir conexão' }).click();
  await expect(importDialog.getByRole('region', { name: 'Prévia da conexão' })).toContainText('Segundo banco');
  await importDialog.getByRole('button', { name: 'Confirmar importação' }).click();
  const connections = page.getByRole('region', { name: 'Conexões' });
  await expect(connections).toContainText('Segundo banco');
  await expect(connections).toContainText('Banco de teste');
});
