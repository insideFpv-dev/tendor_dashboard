/**
 * The 14-step flow (rebuild brief, Part B): who does each step, when it unlocks, and what a
 * tender's next action is. Pure, so it's unit-tested and shared by the API and (copied) the UI.
 * The API refuses any step that isn't unlocked, with the reason from here.
 */

export type State = 'OPEN' | 'NO_BID' | 'WON' | 'LOST' | 'CANCELLED';
export type StepStatus = 'done' | 'now' | 'optional' | 'locked' | 'skipped' | 'closed';

export interface StepDef { n: number; title: string; who: string; tab: 'bid' | 'tec' | 'final' | 'order' }

export const STEPS: StepDef[] = [
  { n: 1, title: 'Upload bid and tech spec', who: 'Sales', tab: 'bid' },
  { n: 2, title: 'Can we do it?', who: 'Tech', tab: 'bid' },
  { n: 3, title: 'Cost price', who: 'Tech', tab: 'bid' },
  { n: 4, title: 'Apply on GeM', who: 'Sales', tab: 'bid' },
  { n: 5, title: 'Pre-bid', who: 'Sales', tab: 'tec' },
  { n: 6, title: 'TEC team', who: 'Sales picks PM and Sales attendees · Tech picks Tech attendees', tab: 'tec' },
  { n: 7, title: 'Competitors taking part', who: 'Sales', tab: 'tec' },
  { n: 8, title: 'Who qualified at TEC', who: 'Sales', tab: 'tec' },
  { n: 9, title: 'Final bidding · L1, L2, L3', who: 'Sales', tab: 'final' },
  { n: 10, title: 'Result', who: 'Automatic', tab: 'final' },
  { n: 11, title: 'Supply order', who: 'Sales', tab: 'order' },
  { n: 12, title: 'Delivery', who: 'Sales', tab: 'order' },
  { n: 13, title: 'ATP', who: 'Tech + Sales', tab: 'order' },
  { n: 14, title: 'Payment received', who: 'Accounts', tab: 'order' },
];

/** What the rules need to know about a tender. */
export interface FlowFacts {
  state: State;
  currentStep: number;
  onHold: boolean;
  bidEndDate: Date | null;
  tecDateTime: Date | null;
  tecVenue: string | null;
  prebid: 'none' | 'attending' | 'not_attending' | 'no_prebid'; // step 5: nothing yet / recorded
  projectManagerId: string | null;
  salesAttendees: number; // incl. names typed in
  techAttendees: number;
  competitors: number; // not counting us
  qualified: boolean | null; // step 8 result for us
}

export interface Fmt { dateTime: (d: Date) => string; date: (d: Date) => string; startOfDay: (d: Date) => Date }

export type Action =
  | 'submit' | 'review' | 'cost' | 'apply' | 'prebid' | 'tecSales' | 'tecTech'
  | 'competitors' | 'qualification' | 'final' | 'noBid' | 'cancel';

const STEP_OF_ACTION: Record<Action, number> = {
  submit: 1, review: 2, cost: 3, apply: 4, prebid: 5, tecSales: 6, tecTech: 6,
  competitors: 7, qualification: 8, final: 9, noBid: 0, cancel: 0,
};

/** TEC team (step 6) is done when both sides have chosen and the date and place are set. */
export const tecTeamComplete = (f: FlowFacts) =>
  !!f.tecDateTime && !!f.tecVenue?.trim() && !!f.projectManagerId && f.salesAttendees > 0 && f.techAttendees > 0;

/**
 * Why an action can't be done now, or null if it can. The API calls this before every step,
 * so nothing can be done out of order or before its date (audit A2).
 */
export function blockedReason(action: Action, f: FlowFacts, now: Date, fmt: Fmt): string | null {
  if (f.state !== 'OPEN') {
    const word = { NO_BID: 'marked no-bid', WON: 'won', LOST: 'lost', CANCELLED: 'cancelled', OPEN: '' }[f.state];
    return `This tender is ${word}, so its bid steps are closed.`;
  }
  const bidClosed = !!f.bidEndDate && now >= f.bidEndDate;

  switch (action) {
    case 'noBid':
      return f.currentStep <= 4 ? null : 'A tender can be marked no-bid only before applying on GeM. Use Cancelled if the buyer cancelled it.';
    case 'cancel':
      return null;
    case 'prebid':
      // Optional; any time before the bid closes
      if (bidClosed) return `The bid closed on ${fmt.dateTime(f.bidEndDate!)}, so the pre-bid can no longer be recorded.`;
      return null;
    case 'tecSales':
    case 'tecTech':
      // Both halves of step 6 can be changed until the competitors are entered
      if (f.currentStep < 6) return 'The TEC team unlocks once the bid is applied on GeM (step 4).';
      if (f.currentStep > 7) return 'The TEC team can’t be changed after the TEC outcome is recorded.';
      return null;
    case 'competitors':
      if (f.currentStep < 7) return 'Competitors can be entered once the TEC team is complete (step 6).';
      if (f.currentStep > 8) return 'The competitors can’t be changed after who qualified is recorded.';
      return null;
  }

  const step = STEP_OF_ACTION[action];
  if (f.currentStep !== step) {
    return f.currentStep > step
      ? 'This step is already done. The page has been refreshed.'
      : `This step unlocks after step ${step - 1} (${STEPS[step - 2]!.title}).`;
  }
  if (action === 'apply' && bidClosed) {
    return `The bid closed on ${fmt.dateTime(f.bidEndDate!)}. Mark it no-bid or cancelled instead.`;
  }
  if (action === 'qualification') {
    if (!f.tecDateTime) return 'The TEC date is not set yet.';
    if (now < fmt.startOfDay(f.tecDateTime)) return `Who qualified can be recorded from ${fmt.date(f.tecDateTime)}, the day of the TEC.`;
  }
  if (action === 'final' && f.bidEndDate && now < f.bidEndDate) {
    return `Final prices can be entered after the bid closes on ${fmt.dateTime(f.bidEndDate)}.`;
  }
  return null;
}

/** Status of each step for the Overview tab. */
export function stepStatus(n: number, f: FlowFacts): StepStatus {
  const closedAt = f.state === 'OPEN' ? null : f.currentStep;
  if (n === 5) {
    if (f.prebid !== 'none') return 'done';
    return closedAt != null && f.state !== 'WON' ? 'skipped' : 'optional';
  }
  if (closedAt != null) {
    if (n < closedAt) return 'done';
    if (n === closedAt) return f.state === 'WON' && n >= 11 ? 'now' : 'closed';
    if (f.state === 'WON' && n > closedAt) return 'locked';
    return 'skipped';
  }
  if (n < f.currentStep) return 'done';
  if (n === f.currentStep) return 'now';
  return 'locked';
}

/** The next thing to do, who does it, and what's blocking it (Bids panel, My work). */
export function nextAction(f: FlowFacts, now: Date, fmt: Fmt): { step: number; who: string; text: string; blocked: string | null } {
  const s = f.currentStep;
  if (f.state === 'NO_BID') return { step: 2, who: '—', text: 'Closed as no-bid', blocked: null };
  if (f.state === 'CANCELLED') return { step: s, who: '—', text: 'Cancelled by the buyer', blocked: null };
  if (f.state === 'LOST') return { step: s, who: '—', text: 'Lost', blocked: null };
  if (s > 14) return { step: 14, who: '—', text: 'Completed and paid', blocked: null };
  const texts: Record<number, [string, string]> = {
    1: ['Sales', 'Check the details read from the bid and send it to Tech'],
    2: ['Tech', f.onHold ? 'Decide on the bid (on hold)' : 'Check the spec and decide: can we do it?'],
    3: ['Tech', 'Enter the cost price and BOM'],
    4: ['Sales', 'Apply on GeM: upload documents and quoted price'],
    6: ['Sales + Tech', !f.projectManagerId || f.salesAttendees === 0 || !f.tecDateTime
      ? 'Set the TEC date and place, project manager and Sales attendees'
      : 'Tech to pick its TEC attendees'],
    7: ['Sales', 'Enter the competitors taking part in the TEC'],
    8: ['Sales', 'Record who qualified at the TEC'],
    9: ['Sales', 'Enter the final prices (L1, L2, L3)'],
    11: ['Sales', 'Enter the supply order'],
    12: ['Sales', 'Delivery: challan, acceptance letter, training sheet and quantities'],
    13: ['Tech + Sales', 'ATP at the client and the drone acceptance certificate'],
    14: ['Accounts', 'Record the payment received'],
  };
  const [who, text] = texts[s] ?? ['—', ''];
  let blocked: string | null = null;
  if (s === 8 && f.tecDateTime && now < fmt.startOfDay(f.tecDateTime)) blocked = `Opens on ${fmt.date(f.tecDateTime)} (TEC day)`;
  if (s === 9 && f.bidEndDate && now < f.bidEndDate) blocked = `Opens after the bid closes, ${fmt.dateTime(f.bidEndDate)}`;
  if (s <= 4 && f.bidEndDate && now >= f.bidEndDate) blocked = `The bid closed on ${fmt.dateTime(f.bidEndDate)} before it was applied`;
  return { step: s, who, text, blocked };
}

/** Ranks bidders by final price, lowest first; equal prices share a rank; no price → no rank. */
export function rank<T extends { finalPrice: number | null }>(rows: T[]): (T & { rank: number | null })[] {
  const priced = rows.filter((r) => r.finalPrice != null).sort((a, b) => a.finalPrice! - b.finalPrice!);
  const out: (T & { rank: number | null })[] = [];
  let r = 0;
  let last: number | null = null;
  priced.forEach((row, i) => {
    if (row.finalPrice !== last) r = i + 1;
    last = row.finalPrice;
    out.push({ ...row, rank: r });
  });
  rows.filter((x) => x.finalPrice == null).forEach((row) => out.push({ ...row, rank: null }));
  return out;
}

/** Step 10: Won if InsideFPV is L1 (a tie at L1 counts as won), otherwise Lost. */
export const resultOf = (ranked: { isUs: boolean; rank: number | null }[]): 'WON' | 'LOST' =>
  ranked.some((b) => b.isUs && b.rank === 1) ? 'WON' : 'LOST';
