import { P } from '../auth/permissions';

/**
 * Removes from a tender everything the user's role may not see (rebuild brief, Part D).
 * Applied to every tender the API returns, so hiding isn't only a matter of the screen:
 * a Tech user can't get the bid PDF, EMD, customer contacts or prices through the API either.
 *
 * Works on plain objects; fields that aren't there are left alone.
 */
export function redactTender<T extends Record<string, unknown>>(t: T, permissions: string[], userId?: string): T {
  const can = (p: string) => permissions.includes(p);
  const out: Record<string, unknown> = { ...t, rawExtractedText: undefined };
  const clear = (...keys: string[]) => keys.forEach((k) => k in out && (out[k] = Array.isArray(out[k]) ? [] : null));

  // 1 · Bid details. Without it: bid no, item, quantity and closing date/time only.
  if (!can(P.bidUpload.view)) {
    clear(
      'bidReleaseDate', 'bidOpeningAt', 'emdAmount', 'epbgPercent', 'epbgDuration', 'customerName', 'customerAddress',
      'customer', 'customerId', 'offerValidityDays', 'deliveryMonths', 'ministry', 'department', 'organisation', 'reverseAuction', 'raRule',
      'bidType', 'pastPerformancePct', 'experienceYears', 'miiClass1Required', 'mseRelaxation', 'startupRelaxation',
      'secondInChargeName', 'secondInChargePhone', 'coName', 'coPhone',
    );
  }
  // Customer contacts need Customers View as well
  if (!can(P.customers.view) && out.customer && typeof out.customer === 'object') {
    out.customer = { ...(out.customer as object), contacts: [] };
  }
  // 2 · Spec checks and decisions
  if (!can(P.techReview.view)) clear('specRequirements', 'techDecisions');
  // 3 · Cost: never to Sales
  if (!can(P.costing.view)) clear('costPrice', 'bomItems');
  // 4 · Quoted price and application
  if (!can(P.apply.view)) clear('quotedPrice');
  // 5 · Pre-bid
  if (!can(P.prebid.view)) {
    clear('prebidHeld', 'prebidAttending', 'prebidSkipReason', 'prebidAttendees', 'prebidOtherAttendees');
    if (!can(P.bidUpload.view)) clear('prebidDateTime', 'prebidVenue');
  }
  // 6 · TEC team: Sales half (PM, Sales attendees) and Tech half; the date and place go to both
  const tecAny = can(P.tecTeam.view) || can(P.tecTech.view);
  if (!tecAny) clear('tecDateTime', 'tecDateTo', 'tecVenue');
  if (!can(P.tecTeam.view)) {
    clear('projectManager', 'projectManagerId', 'tecOtherSales');
    if (Array.isArray(out.tecAttendees)) {
      out.tecAttendees = (out.tecAttendees as { side: string; userId?: string; user?: { id: string } }[])
        .filter((a) => (can(P.tecTech.view) && a.side === 'TECH') || (a.userId ?? a.user?.id) === userId);
    }
  }
  if (!can(P.tecTech.view)) {
    clear('tecOtherTech');
    if (Array.isArray(out.tecAttendees)) {
      out.tecAttendees = (out.tecAttendees as { side: string; userId?: string; user?: { id: string } }[])
        .filter((a) => a.side !== 'TECH' || (a.userId ?? a.user?.id) === userId);
    }
  }
  // 7–9 · Competitors: names (7), who qualified (8), prices and ranks (9)
  if (Array.isArray(out.competitors)) {
    if (!can(P.tecCompetitors.view) && !can(P.tecOutcome.view) && !can(P.finalPrices.view)) out.competitors = [];
    else {
      out.competitors = (out.competitors as Record<string, unknown>[]).map((c) => ({
        ...c,
        ...(can(P.tecOutcome.view) || can(P.finalPrices.view) ? {} : { qualified: null }),
        ...(can(P.finalPrices.view) ? {} : { finalPrice: null, rank: null }),
      }));
    }
  }
  if (!can(P.tecOutcome.view) && !can(P.finalPrices.view)) clear('qualified', 'disqualifyReason');
  // The lost reason names L1's price: final-prices viewers only
  if (!can(P.finalPrices.view) && typeof out.lostReason === 'string' && /₹/.test(out.lostReason)) out.lostReason = 'Lost';
  // Per-item prices follow the same rules: cost (level 1) for cost viewers, quoted for Apply viewers, final for final-price viewers
  if (Array.isArray(out.items)) {
    out.items = (out.items as Record<string, unknown>[]).map((i) => ({
      ...i,
      ...(can(P.costing.view) ? {} : { costPerUnit: null }),
      ...(can(P.apply.view) ? {} : { quotedPerUnit: null }),
      ...(can(P.finalPrices.view) ? {} : { finalPerUnit: null }),
    }));
  }
  if (!can(P.finalPrices.view)) {
    if (out.raResult && typeof out.raResult === 'object') out.raResult = { ...(out.raResult as object), startPrice: null, finalPrice: null };
    if (out.matchingOffer && typeof out.matchingOffer === 'object') out.matchingOffer = { ...(out.matchingOffer as object), priceToMatch: null };
  }
  if (!can(P.tecOutcome.view) && !can(P.techReview.view)) clear('queries', 'openQueries', 'nextReplyDue');
  if (!can(P.tecOutcome.view) && !can(P.finalPrices.view)) clear('representation', 'representationPending');
  if (!can(P.finalPrices.view)) clear('matchingPending', 'lossCategory');
  // 11 · Supply order
  // (Tech needs the order for the ATP and Accounts for the payment, so any order-step View shows it)
  if (![P.supplyOrders.view, P.delivery.view, P.atp.view, P.payment.view].some(can)) clear('supplyOrder', 'order');
  return out as T;
}
