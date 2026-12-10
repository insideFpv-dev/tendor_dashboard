/**
 * Steps 11–16 (rebuild brief v2, Part B and the "Done when" checks). Pure, so they're unit-tested.
 *
 * Order stage   ↔ tender step
 *   DELIVERY         13  (the supply order, step 11, is done when saved with its PDF; ePBG, step 12, runs alongside)
 *   ATP              14
 *   COMPLETED        15  (ATP done: CRAC and invoice next)
 *   INVOICED         16  (waiting for the payment)
 *   PAYMENT_RECEIVED 17  (everything done; warranty runs until its end date)
 * SUPPLY_ORDER is only for orders carried over from the old screens that still need checking.
 */

export type Stage = 'SUPPLY_ORDER' | 'DELIVERY' | 'ATP' | 'COMPLETED' | 'INVOICED' | 'PAYMENT_RECEIVED';

export const STEP_OF_STAGE: Record<Stage, number> = {
  SUPPLY_ORDER: 11, DELIVERY: 13, ATP: 14, COMPLETED: 15, INVOICED: 16, PAYMENT_RECEIVED: 17,
};

export const STAGE_LABEL: Record<Stage, string> = {
  SUPPLY_ORDER: 'Supply order', DELIVERY: 'Delivery', ATP: 'ATP', COMPLETED: 'Completed', INVOICED: 'Invoiced', PAYMENT_RECEIVED: 'Payment received',
};

/** ePBG: 5% of the order value (read from the bid when it says otherwise). */
export const epbgAmount = (orderValue: number, percent = 5) => Math.round(orderValue * percent) / 100;

/** CRAC is due 60 days after acceptance unless the buyer issues it earlier. */
export const CRAC_DAYS = 60;

/** Payment: what should arrive = expected − deductions; anything else is flagged. */
export function paymentCheck(expected: number, deductions: number[], received: number) {
  const due = Math.round((expected - deductions.reduce((a, b) => a + b, 0)) * 100) / 100;
  const diff = Math.round((received - due) * 100) / 100;
  return { due, diff, matches: Math.abs(diff) < 1 };
}

/**
 * Where the payments stand against the invoice: bank credits plus accepted deductions settle it;
 * deductions under review don't. Settled when less than ₹1 is left.
 */
export function settlement(total: number | null, payments: { amount: number; deductions: { amount: number; status?: string | null }[] }[]) {
  const cash = Math.round(payments.reduce((n, p) => n + p.amount, 0) * 100) / 100;
  const accepted = Math.round(payments.reduce((n, p) => n + p.deductions.filter((d) => (d.status ?? 'ACCEPTED') === 'ACCEPTED').reduce((m, d) => m + d.amount, 0), 0) * 100) / 100;
  const pending = Math.round(payments.reduce((n, p) => n + p.deductions.filter((d) => d.status === 'PENDING').reduce((m, d) => m + d.amount, 0), 0) * 100) / 100;
  const balance = total == null ? null : Math.round((total - cash - accepted) * 100) / 100;
  return { cash, accepted, pending, balance, settled: balance != null && balance < 1 && payments.length > 0 };
}

/** A quantity change scales the order value (per unit) and the deliverables. */
export function scaleForQuantity(before: number, after: number, orderValue: number | null, lines: { orderedQty: number }[]) {
  const f = after / before;
  return {
    orderValue: orderValue == null ? null : Math.round(orderValue * f * 100) / 100,
    lines: lines.map((l) => Math.max(0, Math.round(l.orderedQty * f))),
  };
}

/** Lower-case, single spaces: the key used to find a place in the transit table. */
export const placeKey = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Transit days from Surat: the city if it's in the table, otherwise the state. */
export function transitDaysFor(
  table: { key: string; days: number }[], city: string | null | undefined, state: string | null | undefined,
): number | null {
  const byKey = new Map(table.map((r) => [r.key, r.days]));
  return byKey.get(placeKey(city)) ?? byKey.get(placeKey(state)) ?? null;
}

export interface DeliveryFacts {
  challan: boolean;
  /** Acceptance and training are recorded at the ATP now; kept only for old callers */
  acceptanceLetter?: boolean;
  trainingSheet?: boolean;
  lines: { orderedQty: number; deliveredQty: number | null }[];
  /** Lots: delivered quantity is the sum of delivered lots */
  consignments?: { qty: number; status: string; challan: boolean }[];
  orderQty?: number | null;
}

/** Delivered so far = all delivered lots added up. */
export const deliveredQty = (d: DeliveryFacts) => (d.consignments ?? []).filter((c) => c.status === 'DELIVERED').reduce((n, c) => n + c.qty, 0);

/** What's still missing before "Mark delivery done" (empty = ready). */
export function deliveryMissing(d: DeliveryFacts): string[] {
  const missing: string[] = [];
  const lots = d.consignments ?? [];
  if (lots.length) {
    if (lots.some((c) => c.status !== 'DELIVERED')) missing.push('every lot delivered');
    if (lots.some((c) => !c.challan)) missing.push('a challan for every lot');
    if (d.orderQty && deliveredQty(d) < d.orderQty) missing.push(`${d.orderQty - deliveredQty(d)} more delivered (lots add up to ${deliveredQty(d)} of ${d.orderQty})`);
  } else if (!d.challan) missing.push('delivery challan');
  if (!d.lines.length) missing.push('the deliverables list');
  else if (d.lines.some((l) => l.deliveredQty == null)) missing.push('delivered quantities');
  return missing;
}

export interface AtpFacts {
  at: Date | null;
  location: string | null;
  dronesTested: number | null;
  dronesPassed: number | null;
  certificate: boolean;
  /** Training attendance sheet, attached at the ATP */
  trainingSheet?: boolean;
}

/** What's still missing before the order counts as Completed (empty = complete). */
export function atpMissing(a: AtpFacts): string[] {
  const missing: string[] = [];
  if (!a.at || !a.location?.trim()) missing.push('ATP date and place');
  if (a.dronesTested == null || a.dronesPassed == null) missing.push('drones tested and passed');
  if (!a.certificate) missing.push('drone acceptance certificate');
  if (a.trainingSheet === false) missing.push('training attendance sheet');
  return missing;
}

/** Drones passed can't exceed drones tested. */
export const atpCountsError = (tested?: number | null, passed?: number | null) =>
  tested != null && passed != null && passed > tested ? 'Drones passed can’t be more than drones tested' : null;

/** The next thing to do on an order, for the Supply orders table. */
export function orderNext(stage: Stage, facts: { delivery?: DeliveryFacts; atp?: AtpFacts }): { who: string; text: string } {
  switch (stage) {
    case 'SUPPLY_ORDER': return { who: 'Sales', text: 'Check the order details and attach the order PDF' };
    case 'DELIVERY': {
      const m = facts.delivery ? deliveryMissing(facts.delivery) : [];
      return { who: 'Sales', text: m.length ? `Delivery: add ${m.join(', ')}` : 'Mark delivery done' };
    }
    case 'ATP': {
      const m = facts.atp ? atpMissing(facts.atp) : ['ATP date and place'];
      return { who: 'Tech + Sales', text: `ATP: ${m.join(', ')}` };
    }
    case 'COMPLETED': return { who: 'Accounts', text: 'Record the CRAC and the invoice' };
    case 'INVOICED': return { who: 'Accounts', text: 'Record the payment received' };
    default: return { who: '—', text: 'Paid' };
  }
}
