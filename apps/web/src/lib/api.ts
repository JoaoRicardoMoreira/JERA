const API_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3000/api/v1';

type Session = {
  accessToken: string;
  refreshToken: string;
  user?: { name: string; email: string; gender?: import('./types').Gender | null };
};
export const session = {
  get(): Session | null {
    if (typeof window === 'undefined') return null;
    try {
      return JSON.parse(localStorage.getItem('fc_session') ?? 'null');
    } catch {
      return null;
    }
  },
  set(value: Session) {
    localStorage.setItem('fc_session', JSON.stringify(value));
  },
  clear() {
    localStorage.removeItem('fc_session');
  },
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorMessage(reason: unknown, fallback = 'Não foi possível concluir a operação.') {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(
      Array.isArray(body?.message)
        ? body.message.join(', ')
        : body?.message || 'Não foi possível concluir a operação.',
      response.status,
    );
  return (body?.data ?? body) as T;
}

async function send(path: string, init: RequestInit, accessToken?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  try {
    return await fetch(`${API_URL}${path}`, { ...init, headers, cache: 'no-store' });
  } catch (reason) {
    if (init.signal?.aborted) throw reason;
    throw new ApiError('Sem conexão com o servidor. Tente novamente.', 0);
  }
}

let renewal: Promise<void> | null = null;

// As chamadas da tela expiram juntas: todas aguardam a mesma renovação.
function renewSession(refreshToken: string): Promise<void> {
  renewal ??= (async () => {
    try {
      const response = await send('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      });
      session.set(await parse<Session>(response));
    } catch (reason) {
      // Outra aba pode ter renovado a sessão com este mesmo token.
      const stored = session.get();
      if (stored && stored.refreshToken !== refreshToken) return;
      // Só encerra a sessão se o token foi recusado; falha de rede ou limite não desloga.
      if (reason instanceof ApiError && [400, 401, 422].includes(reason.status)) {
        session.clear();
        window.location.href = '/login';
      }
      throw reason;
    }
  })().finally(() => {
    renewal = null;
  });
  return renewal;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const current = session.get();
  const response = await send(path, init, current?.accessToken);
  if (response.status !== 401 || !current?.refreshToken || path.startsWith('/auth/'))
    return parse<T>(response);

  if (session.get()?.accessToken === current.accessToken) await renewSession(current.refreshToken);
  return parse<T>(await send(path, init, session.get()?.accessToken));
}

export function money(value: string | number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number(value),
  );
}
export function date(value: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(new Date(value));
}
export const decimal = (value: number) => value.toFixed(2);

/** Data de hoje no fuso do usuário, no formato aceito por inputs de data. */
export function today() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}
