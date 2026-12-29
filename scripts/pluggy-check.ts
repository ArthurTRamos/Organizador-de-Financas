/**
 * Propósito: Confere a leitura de uma conexão existente da Pluggy pelo terminal.
 * Fluxo: Autentica, consulta a conexão e apresenta apenas os campos da prévia local.
 */

import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { createPluggyClient, pluggyConfiguration, PluggyCheckError, type PluggyInvestment, type PluggyItemClient } from '../server/pluggy.js';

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

/** Consulta os produtos de um Item já selecionado pelo diagnóstico. */
export async function checkPluggy(client: PluggyItemClient) {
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

export function savedItems(env: NodeJS.ProcessEnv) {
  const owner = z.uuid().safeParse(env.PLUGGY_OWNER_USER_ID?.trim());
  if (!owner.success) throw new PluggyCheckError('Preencha PLUGGY_OWNER_USER_ID no ambiente local.');
  const path = env.DATABASE_PATH || 'data/clara.sqlite';
  if (path === ':memory:' || !existsSync(path)) return [];
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const hasConnections = db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'bank_connections' AND type = 'table'").get();
    if (!hasConnections) return [];
    const sandbox = env.PLUGGY_INCLUDE_SANDBOX === 'true' && env.NODE_ENV !== 'production';
    const rows = db.prepare(`SELECT item_id FROM bank_connections WHERE user_id = ? AND lifecycle = 'active'
      AND (sandbox = 0 OR ?) ORDER BY institution, item_id`).all(owner.data, Number(sandbox));
    return rows.map(({ item_id }) => String(item_id));
  } finally {
    db.close();
  }
}

async function main() {
  try {
    if (existsSync('.env')) loadEnvFile();
    const items = savedItems(process.env);
    if (!items.length) {
      console.log('Nenhum Item ativo. Adicione uma conexão na aba Bancos.');
      return;
    }
    const pluggy = createPluggyClient(pluggyConfiguration(process.env));
    for (const [index, itemId] of items.entries()) {
      try {
        const report = await checkPluggy(pluggy.forItem(itemId));
        console.log(`Instituição: ${report.institution}`);
        console.log(`Estado da conexão: ${report.status}${report.executionStatus ? ` (${report.executionStatus})` : ''}`);
        console.log(`\nContas: ${report.accounts.length} registro(s)`);
        if (report.accounts.length) console.table(report.accounts);
        console.log(`\nInvestimentos: ${report.investments.length} registro(s)`);
        if (report.investments.length) console.table(report.investments);
      } catch (error) {
        console.error(`Conexão ${index + 1}: ${error instanceof PluggyCheckError ? error.message : 'Consulta indisponível.'}`);
        process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(error instanceof PluggyCheckError ? error.message : 'Não foi possível concluir a consulta da Pluggy.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
