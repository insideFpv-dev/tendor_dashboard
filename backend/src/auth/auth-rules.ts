/** Pure login rules, no dependencies, so they can be unit-tested. */

/** Name of the httpOnly cookie that carries the login (audit A6: no token in localStorage). */
export const SESSION_COOKIE = 'tender_session';

/** "a=1; tender_session=xyz" → { a: '1', tender_session: 'xyz' } */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { out[k] = part.slice(i + 1).trim(); }
  }
  return out;
}

/** Password rule for passwords people choose: '' if fine, otherwise what's wrong. */
export function passwordProblem(pw: string, email?: string): string {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (!/\p{L}/u.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.';
  if (email && pw.toLowerCase().includes(email.split('@')[0]!.toLowerCase())) return 'Don’t use your email name in the password.';
  if (/^(.)\1+$/.test(pw) || /^(?:0123456789|1234567890|password\d*|qwerty\w*)$/i.test(pw)) return 'This password is too easy to guess.';
  return '';
}

/** Routes a user who must still choose their own password may call. */
export const ALLOWED_BEFORE_PASSWORD_SET = ['/auth/me', '/auth/change-password', '/auth/logout'];

/**
 * Counts attempts per key in a time window (in memory; enough for one server).
 * Used to slow down password guessing and reset-link spam.
 */
export class AttemptLimiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}
  /** Records an attempt; returns false if the key is over the limit. */
  hit(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    recent.push(now);
    this.hits.set(key, recent);
    return recent.length <= this.max;
  }
  clear(key: string) { this.hits.delete(key); }
}

/** Name of the httpOnly cookie Admin's "View as role" sets (the role id). */
export const VIEW_AS_COOKIE = 'tender_view_as';

const SCOPE_KEYS = { all: 'tenders.view', own: 'tenders.own_only', assigned: 'tenders.assigned' };
/** Widest first: all records → at their steps → assigned to them → own and co-worker */
const scopeRank = (keys: string[]) =>
  keys.includes(SCOPE_KEYS.all) ? 3 : keys.includes(SCOPE_KEYS.own) ? 0 : keys.includes(SCOPE_KEYS.assigned) ? 1 : 2;

/**
 * Several roles → the widest permission of them (brief v2, Part D): every module right of any
 * role, and the widest record scope. Session hours: the shortest; two-step login: if any role asks.
 */
export function mergeRoles(roles: { permissions: string[]; sessionHours: number; twoFactor: boolean }[]) {
  const best = Math.max(...roles.map((r) => scopeRank(r.permissions)));
  const keys = new Set(roles.flatMap((r) => r.permissions));
  for (const k of Object.values(SCOPE_KEYS)) keys.delete(k);
  if (best === 3) keys.add(SCOPE_KEYS.all);
  if (best === 1) keys.add(SCOPE_KEYS.assigned);
  if (best === 0) keys.add(SCOPE_KEYS.own);
  return {
    permissions: [...keys],
    sessionHours: Math.min(...roles.map((r) => r.sessionHours)),
    twoFactor: roles.some((r) => r.twoFactor),
  };
}

/** A 6-digit code for two-step login */
export function loginCode(random: () => number = Math.random): string {
  return String(Math.floor(random() * 1_000_000)).padStart(6, '0');
}
