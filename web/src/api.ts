export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export function isUnauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

export function messageFor(error: unknown) {
  if (error instanceof ApiError) return error.message;
  return 'Não foi possível conectar. Confira sua conexão e tente novamente.';
}

export async function request<T>(
  path: string,
  options: { body?: Record<string, unknown>; method?: 'POST'; signal?: AbortSignal; requestId?: string } = {},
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
