import { z } from 'zod';

const apiOrigin = 'https://api.pluggy.ai';
const itemIdFormat = z.uuid();
const authResponse = z.object({ apiKey: z.string().trim().min(1) });
const itemResponse = z.object({
  id: z.string().nullish(),
  clientUserId: z.string().nullish(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
  connector: z.object({
    id: z.number().int().nullish(), name: z.string(), country: z.string().nullish(),
    isOpenFinance: z.boolean().nullish(), isSandbox: z.boolean().nullish(),
  }),
  status: z.string(),
  executionStatus: z.string().nullish(),
});
const product = z.object({
  name: z.string(),
  type: z.string(),
  subtype: z.string().nullish(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/).nullish(),
  balance: z.number().nullish(),
  id: z.string().nullish(),
  updatedAt: z.string().nullish(),
  creditData: z.object({
    brand: z.string().nullish(), creditLimit: z.number().nullish(),
    availableCreditLimit: z.number().nullish(), balanceDueDate: z.string().nullish(),
  }).nullish(),
});
const accountsResponse = z.object({
  page: z.number().int().positive(),
  totalPages: z.number().int().nonnegative(),
  results: z.array(product),
});
const investment = product.extend({
  amount: z.number().nullish(), amountOriginal: z.number().nullish(),
  date: z.string().nullish(), dueDate: z.string().nullish(),
  quantity: z.number().nullish(), rate: z.number().nullish(),
  rateType: z.string().nullish(), status: z.string().nullish(),
  institution: z.object({ name: z.string().nullish() }).nullish(),
});
const investmentsResponse = z.object({
  results: z.array(investment),
  next: z.string().nullable(),
});

export class PluggyCheckError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export function pluggyConfiguration(env: NodeJS.ProcessEnv) {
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
    throw new PluggyCheckError(`${stage}: ${httpFailure(response.status)} (HTTP ${response.status}).`, response.status);
  }

  const body: unknown = await response.json().catch(() => undefined);
  if (signal.aborted) throw new PluggyCheckError(`${stage}: tempo limite excedido.`);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new PluggyCheckError(`${stage}: resposta inesperada da Pluggy.`);
  return parsed.data;
}

const cardMovement = z.object({
  id: z.string(),
  accountId: z.string(),
  providerId: z.string().nullish(),
  description: z.string(),
  amount: z.number(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  date: z.string(),
  type: z.string(),
  status: z.string().nullish(),
  providerCode: z.string().nullish(),
  category: z.string().nullish(),
  creditCardMetadata: z.object({
    installmentNumber: z.number().nullish(),
    totalInstallments: z.number().nullish(),
  }).nullish(),
});
const cardPage = z.object({ results: z.array(cardMovement), next: z.string().nullable() });

export type PluggyAccount = z.infer<typeof product>;
export type PluggyInvestment = z.infer<typeof investment>;
export type PluggyCardMovement = z.infer<typeof cardMovement>;
export type PluggyItem = z.infer<typeof itemResponse>;

export function createPluggyClient({ clientId, clientSecret, itemId }: ReturnType<typeof pluggyConfiguration>, transport = fetch) {
  let auth: { key: Promise<{ apiKey: string }>; expiresAt: number } | undefined;

  async function get<T>(stage: string, path: string, schema: z.ZodType<T>, options?: RequestInit): Promise<T> {
    auth ??= newKey();
    if (auth.expiresAt <= Date.now()) auth = newKey();
    const current = auth;
    try {
      const { apiKey } = await current.key;
      return await request(transport, stage, path, schema, {
        ...options, headers: { 'X-API-KEY': apiKey, ...(options?.body && { 'Content-Type': 'application/json' }) },
      });
    } catch (error) {
      if (auth === current && (error instanceof PluggyCheckError && error.status === 401)) auth = undefined;
      throw error;
    }
  }

  function newKey() {
    const key = request(transport, 'Autenticação', '/auth', authResponse, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret }),
    });
    const entry = { key, expiresAt: Date.now() + 110 * 60_000 };
    void key.catch(() => { if (auth === entry) auth = undefined; });
    return entry;
  }

  async function pages<T>(
    stage: string, path: string, scope: 'itemId' | 'accountId', id: string, query: URLSearchParams,
    schema: z.ZodType<{ results: T[]; next: string | null }>,
  ) {
    const rows: T[] = [];
    const seen = new Set<string>();
    let next: string | null = '?' + query;
    while (next !== null) {
      if (!next.startsWith('?') || new URLSearchParams(next).get(scope) !== id || seen.has(next)) {
        throw new PluggyCheckError(stage + ': cursor inesperado na resposta.');
      }
      seen.add(next);
      const result: { results: T[]; next: string | null } = await get(stage, path + next, schema);
      rows.push(...result.results);
      next = result.next;
    }
    return rows;
  }

  function bound(itemId: string) {
    return {
    itemId,
    item: () => get('Consulta da conexão', '/items/' + itemId, itemResponse),
    async accounts() {
      const rows: PluggyAccount[] = [];
      for (let page = 1; ; page += 1) {
        const query = new URLSearchParams({ itemId, page: String(page), pageSize: '500' });
        const result = await get('Consulta de contas', '/accounts?' + query, accountsResponse);
        if (result.page !== page) throw new PluggyCheckError('Consulta de contas: página inesperada na resposta.');
        rows.push(...result.results);
        if (page >= result.totalPages) return rows;
      }
    },
    investments: () => pages('Consulta de investimentos', '/v2/investments', 'itemId', itemId,
      new URLSearchParams({ itemId }), investmentsResponse),
    cardMovements: (accountId: string, start: string, end: string) => pages(
      'Consulta de movimentações', '/v2/transactions', 'accountId', accountId,
      new URLSearchParams({ accountId, dateFrom: start, dateTo: end }), cardPage,
    ),
    movement: (id: string) => get('Consulta da movimentação', '/transactions/' + encodeURIComponent(id), cardMovement),
    };
  }

  return {
    ...bound(itemId),
    forItem: bound,
    async connectors(includeSandbox: boolean) {
      const result = await get(
        'Lista de conectores', '/connectors?countries=BR&isOpenFinance=true&sandbox=' + includeSandbox,
        z.object({ results: z.array(z.object({
          id: z.number().int(), country: z.string(), isSandbox: z.boolean(), isOpenFinance: z.boolean(),
        })) }),
      );
      return result.results.filter((connector) => connector.country === 'BR' &&
        connector.isOpenFinance && (includeSandbox || !connector.isSandbox))
        .map(({ id, isSandbox }) => ({ id, sandbox: isSandbox }));
    },
    connectToken: (options: { clientUserId: string; oauthRedirectUri?: string; avoidDuplicates: boolean; products?: string[] }, target?: string) =>
      get('Emissão de token de conexão', '/connect_token', z.object({ accessToken: z.string().min(1) }), {
        method: 'POST', body: JSON.stringify({ ...(target && { itemId: target }), options }),
      }),
    deleteItem: (id: string) => get('Desconexão', '/items/' + encodeURIComponent(id), z.unknown(), { method: 'DELETE' }),
  };
}

export type PluggyClient = ReturnType<typeof createPluggyClient>;
export type PluggyItemClient = ReturnType<PluggyClient['forItem']>;
