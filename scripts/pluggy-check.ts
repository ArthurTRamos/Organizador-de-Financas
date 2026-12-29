/**
 * Propósito: Confere a leitura de uma conexão existente da Pluggy pelo terminal.
 * Fluxo: Autentica, consulta a conexão e apresenta apenas os campos da prévia local.
 */

import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { pathToFileURL } from 'node:url';
import { createPluggyClient, pluggyConfiguration, PluggyCheckError, type PluggyInvestment } from '../server/pluggy.js';

function plainText(text: string) {
  return text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
}

function productRow(
  { name, type, subtype, currencyCode }: PluggyInvestment,
  label: string,
  value: number | null | undefined,
) {
  return {
    Nome: plainText(name),
    Tipo: [type, subtype].filter(Boolean).map((part) => plainText(String(part))).join(' / '),
    Moeda: currencyCode ?? 'Não informada',
    Referência: label,
    Valor: value == null ? 'Não informado' : new Intl.NumberFormat('pt-BR',
      currencyCode ? { style: 'currency', currency: currencyCode } : { maximumFractionDigits: 8 },
    ).format(value),
  };
}

/** Consulta apenas o Item configurado. A resposta contém campos prontos para exibição local. */
export async function checkPluggy(env: NodeJS.ProcessEnv, transport = fetch) {
  const client = createPluggyClient(pluggyConfiguration(env), transport);
  const item = await client.item();
  const accounts = (await client.accounts()).map((account) =>
    productRow(account, account.type === 'CREDIT' ? 'Saldo do cartão informado' : 'Saldo informado', account.balance));
  const investments = (await client.investments()).map((entry) =>
    productRow(entry, entry.balance != null ? 'Saldo líquido' : 'Valor bruto', entry.balance ?? entry.amount));

  return {
    institution: plainText(item.connector.name),
    status: plainText(item.status),
    executionStatus: item.executionStatus ? plainText(item.executionStatus) : undefined,
    accounts,
    investments,
  };
}

async function main() {
  try {
    if (existsSync('.env')) loadEnvFile();
    const report = await checkPluggy(process.env);
    console.log(`Instituição: ${report.institution}`);
    console.log(`Estado da conexão: ${report.status}${report.executionStatus ? ` (${report.executionStatus})` : ''}`);
    console.log(`\nContas: ${report.accounts.length} registro(s)`);
    if (report.accounts.length) console.table(report.accounts);
    console.log(`\nInvestimentos: ${report.investments.length} registro(s)`);
    if (report.investments.length) console.table(report.investments);
  } catch (error) {
    console.error(error instanceof PluggyCheckError ? error.message : 'Não foi possível concluir a consulta da Pluggy.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
