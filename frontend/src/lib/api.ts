/**
 * Where the API is. Default ("auto"): the same computer the page came from, on port 4010,
 * so the app works at http://localhost:3010 and at http://10.0.28.69:3010 without changes,
 * and the login cookie is always sent (same site). Set NEXT_PUBLIC_API_URL to a full URL
 * only if the API lives elsewhere (e.g. https://api.example.com behind HTTPS).
 */
const CONFIGURED = process.env.NEXT_PUBLIC_API_URL ?? 'auto';
const API_PORT = process.env.NEXT_PUBLIC_API_PORT ?? '4010';

export function apiUrl(): string {
  if (CONFIGURED !== 'auto') return CONFIGURED.replace(/\/$/, '');
  if (typeof window === 'undefined') return `http://localhost:${API_PORT}`;
  return `${window.location.protocol}//${window.location.hostname}:${API_PORT}`;
}

/** Pages anyone can open without signing in. */
export const PUBLIC_PATHS = ['/login', '/forgot-password', '/reset-password'];

/**
 * JSON or FormData request to the backend. The login travels in an httpOnly cookie that
 * page scripts can't read (audit A6), so nothing is kept in localStorage.
 */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const isForm = opts.body instanceof FormData;
  const res = await fetch(`${apiUrl()}/api${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    credentials: 'include',
    headers: isForm ? {} : { 'Content-Type': 'application/json' },
    body: isForm ? (opts.body as FormData) : opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const onPublicPage = typeof window !== 'undefined' && PUBLIC_PATHS.includes(window.location.pathname);
  if (res.status === 401 && typeof window !== 'undefined' && !onPublicPage && path !== '/auth/login') {
    window.location.href = '/login';
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const message = Array.isArray(err.message) ? err.message.join(', ') : err.message ?? 'Request failed';
    // Go to the password page once; never reload it from itself (that loops and flickers)
    if (res.status === 403 && message === 'Set your own password first' && typeof window !== 'undefined' && window.location.pathname !== '/set-password') {
      window.location.href = '/set-password';
    }
    // The body travels with the error (e.g. existingId for a duplicate bid, to link to it)
    throw Object.assign(new Error(message), { status: res.status, data: err as Record<string, unknown> });
  }
  // Many steps reply with an empty body (Nest sends 201 with nothing for a void handler),
  // so read the text first and only parse it when there is something to parse.
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Extra data the API sent with an error, e.g. { existingId } for a duplicate bid. */
export const errorData = (e: unknown): Record<string, unknown> => ((e as { data?: Record<string, unknown> })?.data ?? {});
