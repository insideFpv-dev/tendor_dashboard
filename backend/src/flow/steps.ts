/**
 * The 16-step flow (rebuild brief v2, Part B): who does each step, when it unlocks, and what a
 * tender's next action is. Pure, so it's unit-tested and shared by the API and (copied) the UI.
 * The API refuses any step that isn't unlocked, with the reason from here.
 */

export type State = 'OPEN' | 'NO_BID' | 'WON' | 'WON_MATCHED' | 'LOST' | 'DISQUALIFIED' | 'CANCELLED';
/** todo = required and already open, but not the current step (pre-bid and competitors can be done early). */
export type StepStatus = 'done' | 'now' | 'todo' | 'optional' | 'locked' | 'skipped' | 'closed';

export interface StepDef { n: number; title: string; who: string; tab: 'bid' | 'tec' | 'final' | 'order' }

/** The 16 steps (rebuild brief v2, Part B). currentStep 17 = everything done (paid). */
export const STEPS: StepDef[] = [
  { n: 1, title: 'Upload Bid and Tech Spec', who: 'Sales', tab: 'bid' },
  { n: 2, title: 'Feasibility', who: 'Tech', tab: 'bid' },
  { n: 3, title: 'Cost Price', who: 'Tech', tab: 'bid' },
  { n: 4, title: 'Apply on GeM', who: 'Sales', tab: 'bid' },
  { n: 5, title: 'Pre-Bid', who: 'Sales', tab: 'tec' },
  { n: 6, title: 'TEC Team', who: 'Sales picks PM and Sales attendees · Tech picks Tech attendees', tab: 'tec' },
  { n: 7, title: 'Competitors Taking Part', who: 'Sales', tab: 'tec' },
  { n: 8, title: 'Clarifications and Qualifications', who: 'Sales (Tech Answers Technical Points)', tab: 'tec' },
  { n: 9, title: 'Reverse Auction and Final Prices', who: 'Sales', tab: 'final' },
  { n: 10, title: 'Result', who: 'Automatic', tab: 'final' },
  { n: 11, title: 'Supply Order', who: 'Sales', tab: 'order' },
  { n: 12, title: 'ePBG', who: 'Accounts', tab: 'order' },
  { n: 13, title: 'Delivery', who: 'Sales', tab: 'order' },
  { n: 14, title: 'ATP', who: 'Tech + Sales', tab: 'order' },
  { n: 15, title: 'CRAC and Invoice', who: 'Accounts', tab: 'order' },
  { n: 16, title: 'Payment Received', who: 'Accounts', tab: 'order' },
];
export const PAID_STEP = 17;
export const isWon = (s: string) => s === 'WON' || s === 'WON_MATCHED';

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
  representationPending?: boolean; // disqualified, representation not decided yet
  epbgDone?: boolean; // step 12 runs alongside delivery
  tecDocs?: number;
  prebidMom?: number; // pre-bid minutes uploaded (step 5 needs them when we attend); undefined = not loaded // TEC documents uploaded (the reverse auction waits for them); undefined = not loaded
}

export interface Fmt { dateTime: (d: Date) => string; date: (d: Date) => string; startOfDay: (d: Date) => Date }

export type Action =
  | 'submit' | 'review' | 'cost' | 'apply' | 'prebid' | 'tecSales' | 'tecTech'
  | 'competitors' | 'qualification' | 'representation' | 'query' | 'ra' | 'final' | 'noBid' | 'cancel' | 'reopen' | 'reviewEdit' | 'corrigendum';

const STEP_OF_ACTION: Record<Action, number> = {
  submit: 1, review: 2, cost: 3, apply: 4, prebid: 5, tecSales: 6, tecTech: 6,
  competitors: 7, qualification: 8, representation: 8, query: 0, ra: 9, final: 9, noBid: 0, cancel: 0, reopen: 0, reviewEdit: 0, corrigendum: 0,
};

const STATE_WORD: Record<State, string> = {
  NO_BID: 'marked no-bid', WON: 'won', WON_MATCHED: 'won (matched L1)', LOST: 'lost', DISQUALIFIED: 'disqualified', CANCELLED: 'cancelled by the buyer', OPEN: '',
};

/** TEC team (step 6) is done when both sides have chosen and the date and place are set. */
export const tecTeamComplete = (f: FlowFacts) =>
  !!f.tecDateTime && !!f.tecVenue?.trim() && !!f.projectManagerId && f.salesAttendees > 0 && f.techAttendees > 0;

/**
 * Why an action can't be done now, or null if it can. The API calls this before every step,
 * so nothing can be done out of order or before its date (audit A2).
 */
export function blockedReason(action: Action, f: FlowFacts, now: Date, fmt: Fmt): string | null {
  // Cancelled by buyer: any step, bid or order, until the tender is closed
  if (action === 'cancel') {
    return f.state === 'OPEN' || (isWon(f.state) && f.currentStep < PAID_STEP) ? null : `This tender is ${STATE_WORD[f.state]}, so it can't be cancelled.`;
  }
  // Reopen: only a no-bid or a cancelled tender
  if (action === 'reopen') return f.state === 'NO_BID' || f.state === 'CANCELLED' ? null : 'Only a no-bid or cancelled tender can be reopened.';
  if (f.state !== 'OPEN') return `This tender is ${STATE_WORD[f.state]}, so its bid steps are closed.`;
  const bidClosed = !!f.bidEndDate && now >= f.bidEndDate;

  switch (action) {
    // Tech changes its feasibility decision: after Yes, until the bid is applied on GeM
    case 'reviewEdit':
      return f.currentStep === 3 || f.currentStep === 4 ? null : 'The feasibility decision can be changed only before the bid is applied on GeM.';
    case 'noBid':
      return f.currentStep <= 4 ? null : 'A tender can be marked no-bid only before applying on GeM. Use Cancelled by buyer if the buyer cancelled it.';
    case 'corrigendum':
      return f.currentStep <= 9 ? null : 'Corrigenda can be recorded until final bidding.';
    case 'query':
      return f.currentStep >= 4 && f.currentStep <= 9 ? null : 'Buyer queries can be recorded once the bid is applied on GeM, until final bidding.';
    case 'prebid':
      // Pre-bid is required: once the flow waits on it, it can still be recorded after closing (e.g. "no pre-bid")
      if (bidClosed && f.currentStep !== 5) return `The bid closed on ${fmt.dateTime(f.bidEndDate!)}, so the pre-bid can no longer be recorded.`;
      return null;
    case 'tecSales':
    case 'tecTech':
      if (f.currentStep === 5) return 'Record the pre-bid first: attending (with the minutes of the meeting), not attending, or no pre-bid.';
      if (f.currentStep < 6) return 'The TEC team unlocks once the bid is applied on GeM.';
      if (f.currentStep > 7) return 'The TEC team can’t be changed after the TEC result is recorded.';
      return null;
    case 'competitors':
      // Open from upload while the bid is open (brief feedback, Dec 2026): competitors are often known early
      return null;
    case 'representation':
      return f.currentStep === 8 && f.representationPending ? null : 'There is no pending disqualification to answer.';
  }

  const step = STEP_OF_ACTION[action];
  // The TEC result can still be edited after it moved the bid on, until the reverse auction is saved
  const editingTec = action === 'qualification' && f.currentStep === 9 && f.state === 'OPEN';
  if (f.currentStep !== step && !editingTec) {
    return f.currentStep > step
      ? 'This step is already done. The page has been refreshed.'
      : `This step unlocks after ${STEPS[step - 2]!.title}.`;
  }
  if (action === 'apply' && bidClosed) {
    return `The bid closed on ${fmt.dateTime(f.bidEndDate!)}. Mark it no-bid or cancelled instead.`;
  }
  if (action === 'qualification') {
    if (f.representationPending) return 'A representation is pending. Record its outcome instead.';
    if (!f.tecDateTime) return 'The TEC date is not set yet.';
    if (now < fmt.startOfDay(f.tecDateTime)) return `Who qualified can be recorded from ${fmt.date(f.tecDateTime)}, the day of the TEC.`;
  }
  if ((action === 'ra' || action === 'final') && f.tecDocs === 0) {
    return 'Upload the TEC documents (in Clarifications and Qualifications) first. The reverse auction opens once they are in.';
  }
  if (action === 'final' && f.bidEndDate && now < f.bidEndDate) {
    return `Final prices can be entered after the bid closes on ${fmt.dateTime(f.bidEndDate)}.`;
  }
  return null;
}

/** Status of each step for the Overview tab and the workflow strip. */
export function stepStatus(n: number, f: FlowFacts): StepStatus {
  const won = isWon(f.state);
  if (n === 5) {
    // Required (Dec 2026). Can be recorded early; after Apply on GeM the flow waits for it.
    // Attending: done once the minutes of the meeting (MOM) are attached
    if (f.prebid !== 'none' && !(f.prebid === 'attending' && f.prebidMom === 0)) return 'done';
    if (f.state === 'NO_BID' || f.state === 'CANCELLED') return 'locked';
    if (f.state !== 'OPEN' && !won) return 'skipped';
    if (f.currentStep === 5) return 'now';
    return f.currentStep > 9 ? 'skipped' : 'todo';
  }
  // ePBG runs alongside delivery once the supply order is saved
  if (n === 12 && won && f.currentStep >= 12) return f.epbgDone ? 'done' : 'now';
  if (won) {
    if (n < Math.min(f.currentStep, 11)) return 'done';
    if (n === 10) return 'done';
    if (n < f.currentStep) return 'done';
    if (n === f.currentStep) return 'now';
    return 'locked';
  }
  if (f.state !== 'OPEN') {
    if (n < f.currentStep) return 'done';
    if (n === f.currentStep) return 'closed';
    // No-bid / cancelled: everything after is locked until the tender is reopened
    return f.state === 'NO_BID' || f.state === 'CANCELLED' ? 'locked' : 'skipped';
  }
  if (n < f.currentStep) return 'done';
  if (n === f.currentStep) return 'now';
  if (n === 7) return f.competitors > 0 ? 'done' : 'todo'; // required; open from upload
  return 'locked';
}

/** The next thing to do, who does it, and what's blocking it (Bids panel, My work). */
export function nextAction(f: FlowFacts, now: Date, fmt: Fmt): { step: number; who: string; text: string; blocked: string | null } {
  const s = f.currentStep;
  if (f.state === 'NO_BID') return { step: s, who: '—', text: 'Closed as No-Bid', blocked: null };
  if (f.state === 'CANCELLED') return { step: s, who: '—', text: 'Cancelled by the Buyer', blocked: null };
  if (f.state === 'LOST') return { step: s, who: '—', text: 'Lost', blocked: null };
  if (f.state === 'DISQUALIFIED') return { step: s, who: '—', text: 'Disqualified', blocked: null };
  if (s >= PAID_STEP) return { step: 16, who: '—', text: 'Completed and Paid', blocked: null };
  const texts: Record<number, [string, string]> = {
    1: ['Sales', 'Check the details read from the bid and send it to Tech'],
    2: ['Tech', f.onHold ? 'Decide on the Bid (on Hold)' : 'Feasibility: Check the Spec and Decide'],
    3: ['Tech', 'Enter the cost per unit for each item'],
    4: ['Sales', 'Apply on GeM: documents and quoted price per item'],
    5: ['Sales', 'Pre-bid: attending, not attending, or no pre-bid'],
    6: ['Sales + Tech', !f.projectManagerId || f.salesAttendees === 0 || !f.tecDateTime
      ? 'Set the TEC date and place, project manager and Sales attendees'
      : 'Tech to Pick Its TEC Attendees'],
    7: ['Sales', 'Enter the competitors taking part in the TEC'],
    8: ['Sales', f.representationPending ? 'Representation: Record the Outcome' : 'Record Who Qualified at the TEC'],
    9: ['Sales', 'Enter the reverse auction and final prices (L1, L2, L3)'],
    10: ['Sales', 'Respond to the Matching Offer'],
    11: ['Sales', 'Enter the Supply Order'],
    12: ['Accounts', 'Record the ePBG'],
    13: ['Sales', 'Delivery: lots, challans, acceptance letter, training sheet and quantities'],
    14: ['Tech + Sales', 'ATP at the client and the drone acceptance certificate'],
    15: ['Accounts', 'Record the CRAC and the Invoice'],
    16: ['Accounts', 'Record the Payment Received'],
  };
  const [who, text] = texts[s] ?? ['—', ''];
  let blocked: string | null = null;
  if (s === 8 && !f.representationPending && f.tecDateTime && now < fmt.startOfDay(f.tecDateTime)) blocked = `Opens on ${fmt.date(f.tecDateTime)} (TEC day)`;
  if (s === 9 && f.bidEndDate && now < f.bidEndDate) blocked = `Opens after the bid closes, ${fmt.dateTime(f.bidEndDate)}`;
  if (s === 9 && f.tecDocs === 0) blocked = 'Opens once the TEC documents are uploaded (Clarifications and Qualifications)';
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

/** Step 10: Won if insideFPV is L1 (a tie at L1 counts as won), otherwise Lost (a matching offer may follow). */
export const resultOf = (ranked: { isUs: boolean; rank: number | null }[]): 'WON' | 'LOST' =>
  ranked.some((b) => b.isUs && b.rank === 1) ? 'WON' : 'LOST';
