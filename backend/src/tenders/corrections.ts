import type { TenderStatus } from '@prisma/client';

/**
 * Admin "Correct" on a finished step (audit A16): which fields each step lets Admin
 * change, and when a step counts as finished. Lists (attendees, BOM lines, bidders) are
 * not corrected here; only single values.
 */

/** Step number (0-based, as in the tracker) of each status. Same as STAGE_INDEX in the frontend. */
export const STEP_OF_STATUS: Record<TenderStatus, number> = {
  DRAFT: 0, PENDING_TECH_REVIEW: 1, ON_HOLD: 1, NOT_BIDDING: 1, BID_PREPARATION: 2, QUOTATION: 3, COSTING: 4,
  TEAM_ASSIGNMENT: 5, TEC: 6, TEC_OUTCOME: 7, DISQUALIFIED: 7, RESULT_AWAITED: 8, WON: 8, LOST: 8, ORDER_RECEIVED: 9,
};
const CLOSED: TenderStatus[] = ['NOT_BIDDING', 'DISQUALIFIED', 'LOST', 'ORDER_RECEIVED'];

/** Fields Admin may correct, per step. Order fields live on the Order record. */
export const CORRECTABLE: Record<number, string[]> = {
  0: ['bidNo', 'bidReleaseDate', 'bidEndDate', 'quantity', 'itemCategory', 'emdAmount', 'epbgPercent', 'epbgDuration',
      'customerName', 'customerAddress', 'prebidDateTime', 'prebidVenue'],
  2: ['secondInChargeName', 'secondInChargePhone', 'coName', 'coPhone', 'prebidSkipReason'],
  3: ['quotedPrice', 'tecDateTime', 'tecVenue'],
  4: ['costPrice'],
  7: ['disqualifyReason'],
  9: ['orderNo', 'orderDate', 'durationMonths'],
};
export const ORDER_FIELDS = ['orderNo', 'orderDate', 'durationMonths'];
export const DATE_FIELDS = ['bidReleaseDate', 'bidEndDate', 'prebidDateTime', 'tecDateTime', 'orderDate'];

/** A step is finished when the tender has moved past it, or the tender closed at it. */
export function isStepFinished(step: number, status: TenderStatus): boolean {
  const at = STEP_OF_STATUS[status];
  return step < at || (step === at && CLOSED.includes(status));
}

/**
 * Checks a correction and returns what actually changes: [{ field, old, new }].
 * Throws a message string for anything not allowed.
 */
export function planCorrection(
  step: number,
  status: TenderStatus,
  changes: Record<string, unknown>,
  current: Record<string, unknown>,
): { field: string; oldValue: unknown; newValue: unknown }[] {
  if (!CORRECTABLE[step]) throw 'This step has nothing that can be corrected here.';
  if (!isStepFinished(step, status)) throw 'Only finished steps can be corrected. Use the step’s own form instead.';
  const unknown = Object.keys(changes).filter((k) => !CORRECTABLE[step]!.includes(k));
  if (unknown.length) throw `These can’t be corrected on this step: ${unknown.join(', ')}`;
  const norm = (k: string, v: unknown) =>
    v == null || v === '' ? null : DATE_FIELDS.includes(k) ? new Date(v as string).toISOString() : String(v);
  return Object.entries(changes)
    .filter(([k, v]) => v !== undefined && norm(k, v) !== norm(k, current[k]))
    .map(([field, v]) => ({ field, oldValue: current[field] ?? null, newValue: v }));
}
