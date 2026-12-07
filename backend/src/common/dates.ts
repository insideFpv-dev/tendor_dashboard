import { IST_OFFSET_MS } from './ist';

/**
 * Adds calendar months in IST, clamping to the last day of the target month.
 * 5 Dec 2026 + 3 → 5 Mar 2027;  31 Jan + 1 → 28/29 Feb. Same result on any server time zone.
 */
export function addMonths(date: Date, months: number): Date {
  const s = new Date(date.getTime() + IST_OFFSET_MS); // IST wall clock, read with UTC methods
  const day = s.getUTCDate();
  s.setUTCDate(1);
  s.setUTCMonth(s.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 0)).getUTCDate();
  s.setUTCDate(Math.min(day, lastDay));
  return new Date(s.getTime() - IST_OFFSET_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000); // IST has no daylight saving, so a day is always 24 h
}
