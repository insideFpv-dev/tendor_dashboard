/**
 * Steps 11–14 (rebuild brief, Part B and the "Done when" checks). Pure, so they're unit-tested.
 *
 * Order stage   ↔ tender step
 *   DELIVERY         12  (the supply order, step 11, is done when the order is saved with its PDF)
 *   ATP              13
 *   COMPLETED        14  (waiting for the payment)
 *   PAYMENT_RECEIVED 15  (everything done)
 * SUPPLY_ORDER is only for orders carried over from the old screens that still need checking.
 */

export type Stage = 'SUPPLY_ORDER' | 'DELIVERY' | 'ATP' | 'COMPLETED' | 'PAYMENT_RECEIVED';

export const STEP_OF_STAGE: Record<Stage, number> = {
  SUPPLY_ORDER: 11, DELIVERY: 12, ATP: 13, COMPLETED: 14, PAYMENT_RECEIVED: 15,
};

export const STAGE_LABEL: Record<Stage, string> = {
  SUPPLY_ORDER: 'Supply order', DELIVERY: 'Delivery', ATP: 'ATP', COMPLETED: 'Completed', PAYMENT_RECEIVED: 'Payment received',
};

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
  acceptanceLetter: boolean;
  trainingSheet: boolean;
  lines: { orderedQty: number; deliveredQty: number | null }[];
}

/** What's still missing before "Mark delivery done" (empty = ready). */
export function deliveryMissing(d: DeliveryFacts): string[] {
  const missing: string[] = [];
  if (!d.challan) missing.push('delivery challan');
  if (!d.acceptanceLetter) missing.push('acceptance letter');
  if (!d.trainingSheet) missing.push('training attendance sheet');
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
}

/** What's still missing before the order counts as Completed (empty = complete). */
export function atpMissing(a: AtpFacts): string[] {
  const missing: string[] = [];
  if (!a.at || !a.location?.trim()) missing.push('ATP date and place');
  if (a.dronesTested == null || a.dronesPassed == null) missing.push('drones tested and passed');
  if (!a.certificate) missing.push('drone acceptance certificate');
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
    case 'COMPLETED': return { who: 'Accounts', text: 'Record the payment received' };
    default: return { who: '—', text: 'Paid' };
  }
}
