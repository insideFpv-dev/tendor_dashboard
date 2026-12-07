/**
 * Indian Standard Time helpers. Everything is stored as UTC and converted to IST
 * only here, so the result is the same on any server, whatever its own time zone.
 * IST is UTC+05:30 all year (no daylight saving).
 */
export const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The IST calendar/clock parts of a moment. */
export function istParts(d: Date) {
  const s = new Date(d.getTime() + IST_OFFSET_MS);
  return { y: s.getUTCFullYear(), m: s.getUTCMonth(), d: s.getUTCDate(), h: s.getUTCHours(), min: s.getUTCMinutes() };
}

/** "18 Dec 2026" */
export function fmtIstDate(v: Date | string | null | undefined): string {
  if (!v) return '—';
  const p = istParts(new Date(v));
  return `${p.d} ${MONTHS[p.m]} ${p.y}`;
}

/** "18 Dec 2026, 2:00 pm IST" — the one date-time format used everywhere. */
export function fmtIst(v: Date | string | null | undefined): string {
  if (!v) return '—';
  const p = istParts(new Date(v));
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${p.d} ${MONTHS[p.m]} ${p.y}, ${h12}:${String(p.min).padStart(2, '0')} ${p.h < 12 ? 'am' : 'pm'} IST`;
}

/** Midnight IST at the start of the IST day containing `v` (as a UTC Date). */
export function startOfIstDay(v: Date): Date {
  const p = istParts(v);
  return new Date(Date.UTC(p.y, p.m, p.d) - IST_OFFSET_MS);
}
