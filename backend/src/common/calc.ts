import { addDays } from './dates';
import { startOfIstDay } from './ist';

/** Calculated values from the rebuild brief (Part B). Pure, so they're unit-tested. */

/** Deliver at site by = order date + days to deliver. */
export const deliverBy = (orderDate: Date, daysToDeliver: number) => addDays(orderDate, daysToDeliver);

/** Dispatch from Surat by = deliver-by − transit days for the delivery place (null if the place isn't in the table). */
export const dispatchBy = (deliverByDate: Date, transitDays: number | null | undefined) =>
  transitDays == null ? null : addDays(deliverByDate, -transitDays);

/**
 * Days left until a date, counted in IST calendar days: 0 = today, 1 = tomorrow, negative = overdue.
 * Shown everywhere a date appears (bid close, TEC, deliver-by, dispatch-by).
 */
export function daysLeft(date: Date | null | undefined, now = new Date()): number | null {
  if (!date) return null;
  return Math.round((startOfIstDay(date).getTime() - startOfIstDay(now).getTime()) / 86_400_000);
}

/** Margin = quoted (or final) price − cost price, as ₹ and %. */
export function margin(price: unknown, cost: unknown): { amount: number; pct: number } | null {
  if (price == null || cost == null || price === '' || cost === '') return null;
  const p = Number(price);
  const amount = p - Number(cost);
  return { amount, pct: p ? Math.round((amount / p) * 1000) / 10 : 0 };
}

/**
 * At risk: the bid closes within 8 days and the tender is blocked or waiting
 * (still before "Apply on GeM" is done).
 */
export function isAtRisk(t: { state: string; currentStep: number; bidEndDate: Date | null; onHold?: boolean }, now = new Date()) {
  if (t.state !== 'OPEN' || !t.bidEndDate || t.currentStep > 4) return false;
  const d = daysLeft(t.bidEndDate, now);
  return d != null && d >= 0 && d <= 8;
}

/** Colour band for a "days left" badge: red ≤ 3, amber ≤ 7 (Bids board). */
export const urgency = (days: number | null) => (days == null ? 'none' : days <= 3 ? 'red' : days <= 7 ? 'amber' : 'none');
