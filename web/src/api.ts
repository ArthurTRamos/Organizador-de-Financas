/**
 * Propósito: Centraliza as requisições e os erros da API no frontend.
 * Fluxo: Na comunicação HTTP, envia as operações da interface ao Express com o cookie da sessão.
 */

export class ApiError extends Error {
  /**
   * @param status Status HTTP da resposta com erro.
   * @param code Identificador do erro enviado pela API ou definido pelo cliente.
   * @param message Mensagem de erro disponível para a interface.
   */
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

/**
 * Identifica a resposta de acesso não autorizado da API.
 * @param error Falha capturada durante a requisição.
 * @returns true quando a API responde com o status 401.
 */
export function isUnauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

/**
 * Seleciona a mensagem que pode ser exibida ao usuário.
 * @param error Falha capturada durante a requisição.
 * @returns Mensagem da API ou texto padrão para falhas de conexão.
 */
export function messageFor(error: unknown) {
  if (error instanceof ApiError) return error.message;
  return 'Não foi possível conectar. Confira sua conexão e tente novamente.';
}

/**
 * Faz uma requisição na mesma origem usando a sessão do navegador.
 * @param path Caminho da rota a partir de /api.
 * @param options Corpo JSON, método, sinal de cancelamento e chave de reenvio opcionais.
 * @returns Corpo da resposta interpretado como T ou undefined para o status 204.
 * @throws {ApiError} Se a resposta HTTP indicar falha.
 */
export async function request<T>(
  path: string,
  options: { body?: Record<string, unknown>; method?: 'POST' | 'PATCH' | 'DELETE'; signal?: AbortSignal; requestId?: string } = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: {
      ...(options.body && { 'Content-Type': 'application/json' }),
      ...(options.requestId && { 'Idempotency-Key': options.requestId }),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new ApiError(response.status, problem.code ?? 'request_failed',
      problem.message ?? 'Ocorreu um erro. Tente novamente.');
  }
  return response.status === 204 ? undefined as T : response.json();
}
