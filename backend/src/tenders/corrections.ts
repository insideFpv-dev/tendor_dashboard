/**
 * Admin "Correct" on a finished step (audit A16): which fields each step lets Admin change,
 * and when a step counts as finished. Steps are numbered 1–16 (rebuild brief, Part B).
 * Lists (attendees, BOM lines, bidders) are corrected by Admin on the step's own form while
 * it is open; here only single values.
 */

export const CORRECTABLE: Record<number, string[]> = {
  1: ['bidNo', 'bidReleaseDate', 'bidEndDate', 'bidOpeningAt', 'quantity', 'itemCategory', 'emdAmount', 'epbgPercent',
      'epbgDuration', 'customerName', 'customerAddress', 'prebidDateTime', 'prebidVenue', 'offerValidityDays', 'deliveryDays', 'prebidHeld'],
  3: ['costPrice'],
  4: ['quotedPrice'],
  5: ['prebidDateTime', 'prebidVenue', 'prebidSkipReason', 'prebidHeld'],
  6: ['tecDateTime', 'tecDateTo', 'tecVenue'],
  8: ['disqualifyReason'],
};
export const DATE_FIELDS = ['bidReleaseDate', 'bidEndDate', 'bidOpeningAt', 'prebidDateTime', 'tecDateTime', 'tecDateTo'];

/** A step is finished when the tender has moved past it, or the tender closed at it. Pre-bid: once recorded. */
export function isStepFinished(step: number, t: { currentStep: number; state: string; prebidRecorded?: boolean }): boolean {
  if (step === 5) return !!t.prebidRecorded;
  return step < t.currentStep || (step === t.currentStep && t.state !== 'OPEN' && !((t.state === 'WON' || t.state === 'WON_MATCHED') && step >= 11));
}

/**
 * Checks a correction and returns what actually changes: [{ field, old, new }].
 * Throws a message string for anything not allowed.
 */
export function planCorrection(
  step: number,
  t: { currentStep: number; state: string; prebidRecorded?: boolean },
  changes: Record<string, unknown>,
  current: Record<string, unknown>,
): { field: string; oldValue: unknown; newValue: unknown }[] {
  if (t.state === 'NO_BID' || t.state === 'CANCELLED') throw 'This tender is closed. Reopen it to change anything.';
  if (!CORRECTABLE[step]) throw 'This step has nothing that can be corrected here.';
  if (!isStepFinished(step, t)) throw 'Only finished steps can be corrected. Use the step’s own form instead.';
  const unknown = Object.keys(changes).filter((k) => !CORRECTABLE[step]!.includes(k));
  if (unknown.length) throw `These can’t be corrected on this step: ${unknown.join(', ')}`;
  const norm = (k: string, v: unknown) =>
    v == null || v === '' ? null : DATE_FIELDS.includes(k) ? new Date(v as string).toISOString() : String(v);
  return Object.entries(changes)
    .filter(([k, v]) => v !== undefined && norm(k, v) !== norm(k, current[k]))
    .map(([field, v]) => ({ field, oldValue: current[field] ?? null, newValue: v }));
}
