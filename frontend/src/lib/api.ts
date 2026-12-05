export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4010';

export function getToken(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem('token');
}

/** JSON or FormData request to the backend with the login token attached. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const isForm = opts.body instanceof FormData;
  const res = await fetch(`${API_URL}/api${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: {
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
    },
    body: isForm ? (opts.body as FormData) : opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401 && typeof window !== 'undefined') {
    localStorage.removeItem('token');
    window.location.href = '/login';
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(Array.isArray(err.message) ? err.message.join(', ') : err.message ?? 'Request failed');
  }
  // Many steps reply with an empty body (Nest sends 201 with nothing for a void handler),
  // so read the text first and only parse it when there is something to parse.
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
