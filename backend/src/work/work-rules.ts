/**
 * My work (rebuild brief, Part C 1): which tasks wait on a user, when they're due, and which
 * dates are coming up. Pure, so they're unit-tested; the service feeds it tenders the user can see.
 */

export interface WorkTender {
  id: string;
  /** Final BOM: open (L1 in the RA, won, or a supply order) and how many lines it has; deliveryDone = can't change any more */
  finalBom?: { open: boolean; items: number; deliveryDone: boolean };
  bidNo: string;
  customerName: string | null;
  itemCategory: string | null;
  quantity: number | null;
  state: string;
  currentStep: number;
  onHold: boolean;
  ownerId: string | null;
  createdById: string;
  bidEndDate: Date | null;
  bidOpeningAt: Date | null;
  prebidDateTime: Date | null;
  prebidVenue: string | null;
  prebidRecorded: boolean;
  tecDateTime: Date | null;
  tecVenue: string | null;
  tecSalesDone: boolean; // date, place, PM and Sales attendees in
  tecTechDone: boolean;
  reviewOn: Date | null; // on hold until
  atStepSince: Date;
  order: {
    id: string; orderNo: string | null; stage: string; deliverBy: Date; dispatchBy: Date | null; atpAt: Date | null; atpLocation: string | null;
    epbgDone?: boolean; expectedPaymentOn?: Date | null;
  } | null;
  representationDeadline?: Date | null; // disqualified, representation pending
  matchingRespondBy?: Date | null; // matching offer waiting for our answer
  openQueries?: { question: string; replyDue: Date }[];
}

export interface Task {
  tenderId: string;
  orderId: string | null;
  bidNo: string;
  title: string; // customer or item
  step: number;
  text: string;
  due: Date | null;
  dueLabel: string; // "Bid closes", "TEC", "Deliver by"…
  opensOn: Date | null; // can't be done before this
  href: string;
}

const can = (perms: string[], mod: string) => perms.includes(`${mod}.edit`);

/** Tasks on one tender for a user with these permissions. */
export function tasksFor(t: WorkTender, perms: string[], now = new Date()): Task[] {
  const out: Task[] = [];
  const title = t.customerName ?? `${t.itemCategory ?? 'Item'} × ${t.quantity ?? '—'}`;
  const base = { tenderId: t.id, orderId: t.order?.id ?? null, bidNo: t.bidNo, title, opensOn: null as Date | null };
  const tender = (tab: string) => `/tenders/${t.id}?tab=${tab}`;
  const add = (step: number, mod: string, text: string, due: Date | null, dueLabel: string, href: string, opensOn: Date | null = null) => {
    if (can(perms, mod)) out.push({ ...base, step, text, due, dueLabel, href, opensOn });
  };
  const s = t.currentStep;

  if (t.state === 'OPEN') {
    if (s === 1) add(1, 'bid_upload', 'Check the details and send to Tech', t.bidEndDate, 'Bid closes', `/tenders/new?id=${t.id}`);
    if (s === 2) add(2, 'tech_review', t.onHold ? 'Decide on the bid (on hold)' : 'Feasibility', t.onHold && t.reviewOn ? t.reviewOn : t.bidEndDate, t.onHold ? 'Review on' : 'Bid closes', '/tech-desk');
    if (s === 3) add(3, 'costing', 'Enter the cost per unit for each item', t.bidEndDate, 'Bid closes', '/tech-desk');
    if (s === 4) add(4, 'apply', 'Apply on GeM: documents and quoted price per item', t.bidEndDate, 'Bid closes', tender('apply'));
    // Pre-bid: optional, only while there is a pre-bid date ahead and nothing recorded yet
    if (!t.prebidRecorded && t.prebidDateTime && t.prebidDateTime > now && (!t.bidEndDate || t.bidEndDate > now)) {
      add(5, 'prebid', `Record the pre-bid${t.prebidVenue ? ` at ${t.prebidVenue}` : ''}`, t.prebidDateTime, 'Pre-bid', tender('tec'));
    }
    if (s === 6) {
      if (!t.tecSalesDone) add(6, 'tec_team', 'Set the TEC date, place, project manager and Sales attendees', t.tecDateTime ?? t.bidEndDate, t.tecDateTime ? 'TEC' : 'Bid closes', tender('tec'));
      if (!t.tecTechDone) add(6, 'tec_tech', 'Pick who from Tech goes to the TEC', t.tecDateTime, 'TEC', '/tech-desk');
    }
    if (s === 7) add(7, 'tec_competitors', 'Enter the competitors taking part', t.tecDateTime, 'TEC', tender('tec'));
    if (s === 8 && t.representationDeadline) add(8, 'tec_outcome', 'Representation: file it and record the outcome', t.representationDeadline, 'Representation due', tender('tec'));
    else if (s === 8) add(8, 'tec_outcome', 'Record who qualified at the TEC', t.tecDateTime, 'TEC', tender('tec'), t.tecDateTime);
    if (s === 9) add(9, 'final_prices', 'Enter the reverse auction and final prices', t.bidEndDate, 'Bid closes', tender('final'), t.bidEndDate);
    if (s === 10 && t.matchingRespondBy) add(10, 'final_prices', 'Respond to the matching offer', t.matchingRespondBy, 'Respond by', tender('final'));
    // Buyer queries waiting for a reply (any step while open)
    for (const q of t.openQueries ?? []) add(8, 'tec_outcome', `Reply to the buyer's query: ${q.question.slice(0, 60)}`, q.replyDue, 'Reply due', tender('tec'));
  }
  // Final BOM: from L1 in the reverse auction or the supply order, whichever is first, until it's entered
  if (t.finalBom?.open && !t.finalBom.items && !t.finalBom.deliveryDone && (t.state === 'OPEN' || t.state === 'WON' || t.state === 'WON_MATCHED')) {
    add(11, 'final_bom', 'Enter the Final BOM', t.order?.deliverBy ?? null, t.order ? 'Deliver by' : '', `/final-bom?bid=${t.id}`);
  }
  if (t.state === 'WON' || t.state === 'WON_MATCHED') {
    if (s === 11 && !t.order) add(11, 'supply_orders', 'Enter the supply order', null, '', `/orders?new=${t.id}`);
    if (t.order) {
      const order = `/orders/${t.order.id}`;
      if (t.order.stage === 'SUPPLY_ORDER') add(11, 'supply_orders', 'Check the supply order and attach its PDF', t.order.deliverBy, 'Deliver by', order);
      if (!t.order.epbgDone && t.order.stage !== 'SUPPLY_ORDER' && t.order.stage !== 'PAYMENT_RECEIVED') add(12, 'epbg', 'Record the ePBG', null, '', `${order}?tab=epbg`);
      if (t.order.stage === 'DELIVERY') add(13, 'delivery', 'Delivery: lots, challans, documents and quantities', t.order.dispatchBy ?? t.order.deliverBy, t.order.dispatchBy ? 'Dispatch by' : 'Deliver by', `${order}?tab=delivery`);
      if (t.order.stage === 'ATP') add(14, 'atp', t.order.atpAt ? 'ATP results and acceptance certificate' : 'Set the ATP date and team', t.order.atpAt, t.order.atpAt ? 'ATP' : '', `${order}?tab=atp`);
      if (t.order.stage === 'COMPLETED') add(15, 'payment', 'Record the CRAC and the invoice', null, '', `${order}?tab=payment`);
      if (t.order.stage === 'INVOICED') add(16, 'payment', 'Record the payment received', t.order.expectedPaymentOn ?? null, 'Payment expected', `${order}?tab=payment`);
    }
  }
  return out;
}

/** "Waiting on others": the user's own tenders whose next step is someone else's. */
export function waitingOnOthers(t: WorkTender, userId: string, perms: string[]): boolean {
  if ((t.ownerId ?? t.createdById) !== userId) return false;
  if (t.state !== 'OPEN' && !((t.state === 'WON' || t.state === 'WON_MATCHED') && t.currentStep <= 16)) return false;
  return tasksFor(t, perms).length === 0;
}

export interface Upcoming { tenderId: string; orderId: string | null; bidNo: string; title: string; kind: string; at: Date; place: string | null }

/** Dates coming up on a tender within `days`. */
export function upcoming(t: WorkTender, now: Date, days = 14): Upcoming[] {
  const until = new Date(now.getTime() + days * 86_400_000);
  const title = t.customerName ?? t.itemCategory ?? t.bidNo;
  const list: Upcoming[] = [];
  const push = (kind: string, at: Date | null, place: string | null = null) => {
    if (at && at >= now && at <= until) list.push({ tenderId: t.id, orderId: t.order?.id ?? null, bidNo: t.bidNo, title, kind, at, place });
  };
  if (t.state === 'OPEN') {
    push('Pre-bid', t.prebidDateTime, t.prebidVenue);
    push('Bid closes', t.bidEndDate);
    push('TEC', t.tecDateTime, t.tecVenue);
  }
  if (t.order && (t.state === 'WON' || t.state === 'WON_MATCHED')) {
    if (t.order.stage === 'DELIVERY' || t.order.stage === 'SUPPLY_ORDER') {
      push('Dispatch by', t.order.dispatchBy);
      push('Deliver by', t.order.deliverBy);
    }
    if (t.order.stage === 'ATP') push('ATP', t.order.atpAt, t.order.atpLocation);
  }
  return list;
}

/** Sort: overdue and soonest first; tasks without a date last. */
export const byDue = (a: { due: Date | null }, b: { due: Date | null }) =>
  (a.due?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.due?.getTime() ?? Number.MAX_SAFE_INTEGER);

/** Reasons for losing or passing, grouped for the Reports page. */
const NO_BID_LABEL: Record<string, string> = {
  NOT_FEASIBLE: 'No-bid: not feasible', LOW_MARGIN: 'No-bid: low margin', ELIGIBILITY: 'No-bid: eligibility', TIMELINE: 'No-bid: timeline', OTHER: 'No-bid: other',
};
const LOSS_LABEL: Record<string, string> = {
  PRICE: 'Lost on price', DISQUALIFIED: 'Disqualified at the TEC', DECLINED_MATCHING: 'Declined the matching offer',
};
export function reasonGroup(t: {
  state: string; noBidReason: string | null; lostReason: string | null; qualified: boolean | null; techSaidNo: boolean;
  noBidCategory?: string | null; lossCategory?: string | null;
}): string | null {
  if (t.state === 'NO_BID') return (t.noBidCategory && NO_BID_LABEL[t.noBidCategory]) || (t.techSaidNo ? 'No-bid: Tech said no' : 'No-bid: Sales decided');
  if (t.state === 'CANCELLED') return 'Cancelled by the buyer';
  if (t.state === 'DISQUALIFIED') return LOSS_LABEL.DISQUALIFIED!;
  if (t.state === 'LOST') return (t.lossCategory && LOSS_LABEL[t.lossCategory]) || (t.qualified === false ? 'Disqualified at the TEC' : 'Lost on price');
  return null;
}
