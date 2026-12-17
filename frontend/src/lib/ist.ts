/**
 * Indian Standard Time helpers for the browser. Values from the API are UTC; these show
 * them in IST and turn what someone types into a date field back into UTC, whatever time
 * zone the computer is set to. IST is UTC+05:30 all year.
 */
const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(v: string | Date) {
  const s = new Date(new Date(v).getTime() + IST_OFFSET_MS);
  return { y: s.getUTCFullYear(), m: s.getUTCMonth(), d: s.getUTCDate(), h: s.getUTCHours(), min: s.getUTCMinutes() };
}
const pad = (n: number) => String(n).padStart(2, '0');

/** "18 Dec 2026" */
export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const p = parts(v);
  return `${p.d} ${MONTHS[p.m]} ${p.y}`;
}

/** "18 Dec 2026 14:00 IST" (24-hour) — the one date-time format used everywhere. */
export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const p = parts(v);
  return `${p.d} ${MONTHS[p.m]} ${p.y} ${pad(p.h)}:${pad(p.min)} IST`;
}

/** A date range: "18 Dec 2026", or "18 Dec 2026 – 20 Dec 2026". */
export function fmtRange(from: string | Date | null | undefined, to?: string | Date | null): string {
  if (!from) return '—';
  const a = fmtDate(from);
  const b = to ? fmtDate(to) : a;
  return a === b ? a : `${a} – ${b}`;
}

/** API value → what a <input type="date"> or "datetime-local"> should show, in IST. */
export function toIstInput(v: string | null | undefined, kind: 'date' | 'datetime-local'): string {
  if (!v) return '';
  const p = parts(v);
  const date = `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
  return kind === 'date' ? date : `${date}T${pad(p.h)}:${pad(p.min)}`;
}

/** What someone typed in a date / datetime-local field (meant as IST) → UTC ISO string for the API. */
export function fromIstInput(v: string | null | undefined): string | undefined {
  if (!v) return undefined;
  const withTime = v.length === 10 ? `${v}T00:00` : v.slice(0, 16);
  const d = new Date(`${withTime}:00+05:30`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Same month rule as the backend, in IST: 31 Jan + 1 month = 28 Feb. Takes and returns UTC ISO. */
export function addMonthsIst(iso: string, months: number): string {
  const s = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  const day = s.getUTCDate();
  s.setUTCDate(1);
  s.setUTCMonth(s.getUTCMonth() + months);
  s.setUTCDate(Math.min(day, new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 0)).getUTCDate()));
  return new Date(s.getTime() - IST_OFFSET_MS).toISOString();
}

/** "14 Dec 14:00" (24-hour) — compact, for cards and tables (still IST). Date only when there is no time. */
export function fmtShort(v: string | Date | null | undefined, withTime = true): string {
  if (!v) return '—';
  const p = parts(v);
  if (!withTime) return `${p.d} ${MONTHS[p.m]}`;
  return `${p.d} ${MONTHS[p.m]} ${pad(p.h)}:${pad(p.min)}`;
}

/** Adds whole days (same as the backend's addDays). Takes and returns UTC ISO. */
export function addDaysIst(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * 86_400_000).toISOString();
}

/** Calendar days from today to a date, in IST: 0 today, 1 tomorrow, negative overdue. */
export function daysFromToday(v: string | Date | null | undefined): number | null {
  if (!v) return null;
  const day = (d: Date) => { const p = parts(d); return Date.UTC(p.y, p.m, p.d); };
  return Math.round((day(new Date(v)) - day(new Date())) / 86_400_000);
}
