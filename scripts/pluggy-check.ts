/**
 * Propósito: Confere a leitura de uma conexão existente da Pluggy pelo terminal.
 * Fluxo: Autentica, consulta a conexão e apresenta apenas os campos da prévia local.
 */

import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

const apiOrigin = 'https://api.pluggy.ai';
const itemIdFormat = z.uuid();
const authResponse = z.object({ apiKey: z.string().trim().min(1) });
const itemResponse = z.object({
  connector: z.object({ name: z.string() }),
  status: z.string(),
  executionStatus: z.string().nullish(),
});
const product = z.object({
  name: z.string(),
  type: z.string(),
  subtype: z.string().nullish(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/).nullish(),
  balance: z.number().nullish(),
});
const accountsResponse = z.object({
  page: z.number().int().positive(),
  totalPages: z.number().int().nonnegative(),
  results: z.array(product),
});
const investmentsResponse = z.object({
  results: z.array(product.extend({ amount: z.number().nullish() })),
  next: z.string().nullable(),
});

class PluggyCheckError extends Error {}

function configuration(env: NodeJS.ProcessEnv) {
  const { PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_ITEM_ID } = env;
  const clientId = PLUGGY_CLIENT_ID?.trim();
  const clientSecret = PLUGGY_CLIENT_SECRET?.trim();
  const itemId = PLUGGY_ITEM_ID?.trim();

  if (!clientId || !clientSecret || !itemId) {
    const missing = Object.entries({
      PLUGGY_CLIENT_ID: clientId, PLUGGY_CLIENT_SECRET: clientSecret, PLUGGY_ITEM_ID: itemId,
    }).filter(([, value]) => !value).map(([key]) => key);
    throw new PluggyCheckError(`Preencha no ambiente local: ${missing.join(', ')}.`);
  }
  if (!itemIdFormat.safeParse(itemId).success) {
    throw new PluggyCheckError('PLUGGY_ITEM_ID deve ser o UUID da conexão no painel da Pluggy.');
  }
  return { clientId, clientSecret, itemId };
}

function httpFailure(status: number) {
  switch (status) {
    case 401: return 'credenciais rejeitadas';
    case 403: return 'acesso negado pela Pluggy';
    case 404: return 'recurso não encontrado';
    case 429: return 'limite de requisições atingido';
    default: return 'a Pluggy retornou um erro';
  }
}

async function request<T>(
  transport: typeof fetch, stage: string, path: string, schema: z.ZodType<T>, init?: RequestInit,
): Promise<T> {
  const signal = AbortSignal.timeout(15_000);
  let response: Response;
  try {
    response = await transport(new URL(path, apiOrigin), { ...init, signal, redirect: 'error' });
  } catch {
    throw new PluggyCheckError(`${stage}: ${signal.aborted ? 'tempo limite excedido' : 'falha de comunicação com a Pluggy'}.`);
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new PluggyCheckError(`${stage}: ${httpFailure(response.status)} (HTTP ${response.status}).`);
  }

  const body: unknown = await response.json().catch(() => undefined);
  if (signal.aborted) throw new PluggyCheckError(`${stage}: tempo limite excedido.`);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new PluggyCheckError(`${stage}: resposta inesperada da Pluggy.`);
  return parsed.data;
}

function plainText(text: string) {
  return text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
}

function productRow(
  { name, type, subtype, currencyCode }: z.infer<typeof product>,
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
  const { clientId, clientSecret, itemId } = configuration(env);
  const { apiKey } = await request(transport, 'Autenticação', '/auth', authResponse, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  const init = { headers: { 'X-API-KEY': apiKey } };
  const item = await request(transport, 'Consulta da conexão', `/items/${itemId}`, itemResponse, init);

  const accounts = [];
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ itemId, page: String(page), pageSize: '500' });
    const result = await request(transport, 'Consulta de contas', `/accounts?${query}`, accountsResponse, init);
    if (result.page !== page) throw new PluggyCheckError('Consulta de contas: página inesperada na resposta.');
    for (const account of result.results) {
      const label = account.type === 'CREDIT' ? 'Fatura em aberto' : 'Saldo informado';
      accounts.push(productRow(account, label, account.balance));
    }
    if (page >= result.totalPages) break;
  }

  const investments = [];
  const seen = new Set<string>();
  let query: string | null = `?${new URLSearchParams({ itemId })}`;
  while (query) {
    if (!query.startsWith('?') || new URLSearchParams(query).get('itemId') !== itemId || seen.has(query)) {
      throw new PluggyCheckError('Consulta de investimentos: cursor inesperado na resposta.');
    }
    seen.add(query);
    const result: z.infer<typeof investmentsResponse> = await request(
      transport, 'Consulta de investimentos', `/v2/investments${query}`, investmentsResponse, init,
    );
    for (const investment of result.results) {
      const label = investment.balance != null ? 'Saldo líquido' : 'Valor bruto';
      investments.push(productRow(investment, label, investment.balance ?? investment.amount));
    }
    query = result.next;
  }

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
