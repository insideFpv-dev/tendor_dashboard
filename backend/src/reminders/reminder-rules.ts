/**
 * Reminder rules (brief v2, Part F 4): per event, when to remind (offsets before the date, in days or
 * hours), who, and escalation. Admin edits them in Settings → Reminders. Pure, so tested.
 */

export type ReminderEvent =
  | 'BID_CLOSE' | 'PREBID' | 'CLARIFICATION_DUE' | 'TEC' | 'RA' | 'MATCHING_OFFER' | 'REPRESENTATION'
  | 'DELIVER_BY' | 'DISPATCH_BY' | 'ATP' | 'EPBG_EXPIRY' | 'COMPANY_DOC_EXPIRY' | 'WARRANTY_END' | 'PAYMENT_EXPECTED'
  | 'TECH_WAITING';

/** Who gets it. DEFAULT = the people the step picks (owner and co-workers, attendees, the person who answers). */
export const RECIPIENTS = ['DEFAULT', 'ADMIN', 'MANAGERS', 'ACCOUNTS', 'HR'] as const;
export type Recipient = (typeof RECIPIENTS)[number];
export const RECIPIENT_ROLES: Record<Exclude<Recipient, 'DEFAULT'>, string[]> = {
  ADMIN: ['Admin'], MANAGERS: ['Sales Manager', 'Tech Manager', 'Management'], ACCOUNTS: ['Accounts'], HR: ['HR'],
};

export interface RuleDef {
  event: ReminderEvent;
  label: string;
  offsets: string;
  recipients: Recipient[];
  escalateAfterHours: number | null;
  escalateTo: Recipient[];
  /** What "escalate after" means for this event */
  escalateHint?: string;
}

export const DEFAULT_RULES: RuleDef[] = [
  { event: 'BID_CLOSE', label: 'Bid closes', offsets: '3d,1d,6h', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'PREBID', label: 'Pre-bid meeting', offsets: '1d', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'CLARIFICATION_DUE', label: 'Clarification reply due', offsets: '1d,2h', recipients: ['DEFAULT'], escalateAfterHours: 12, escalateTo: ['ADMIN'], escalateHint: 'hours before the reply is due, if still unanswered' },
  { event: 'TEC', label: 'TEC', offsets: '1d', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'RA', label: 'Reverse auction', offsets: '1d,2h', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'MATCHING_OFFER', label: 'Matching offer: respond by', offsets: '1d,6h', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'REPRESENTATION', label: 'Representation deadline', offsets: '1d,6h', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'DELIVER_BY', label: 'Deliver by', offsets: '7d,1d', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'DISPATCH_BY', label: 'Dispatch from Surat by', offsets: '2d,0d', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'ATP', label: 'ATP', offsets: '1d', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'EPBG_EXPIRY', label: 'ePBG expires', offsets: '60d', recipients: ['DEFAULT', 'ACCOUNTS'], escalateAfterHours: null, escalateTo: [] },
  { event: 'COMPANY_DOC_EXPIRY', label: 'Company document expires', offsets: '30d', recipients: ['DEFAULT', 'ADMIN'], escalateAfterHours: null, escalateTo: [] },
  { event: 'WARRANTY_END', label: 'Warranty ends', offsets: '90d', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'PAYMENT_EXPECTED', label: 'Payment expected', offsets: '0d', recipients: ['DEFAULT'], escalateAfterHours: null, escalateTo: [] },
  { event: 'TECH_WAITING', label: 'Feasibility or cost price waiting with Tech', offsets: '', recipients: [], escalateAfterHours: 48, escalateTo: ['ADMIN'], escalateHint: 'hours waiting, then "Escalated" and a notice' },
];

const H = 3_600_000;

/** "3d,1d,6h" → milliseconds before the date. "0d" = on the day. Throws on anything else. */
export function parseOffsets(s: string): number[] {
  const parts = s.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
  return parts.map((p) => {
    const m = /^(\d{1,3})\s*([dh])$/.exec(p);
    if (!m) throw new Error(`"${p}" isn't an offset: use days or hours like 3d, 1d, 6h`);
    return Number(m[1]) * (m[2] === 'd' ? 24 : 1) * H;
  });
}

/** Problem with an offsets string for the settings form, or '' */
export function offsetsError(s: string): string {
  if (!s.trim()) return '';
  try {
    const ms = parseOffsets(s);
    return ms.length > 8 ? 'Up to 8 reminders per event' : '';
  } catch (e) {
    return (e as Error).message;
  }
}

/** When each reminder goes out; past times are dropped. */
export function remindTimes(date: Date, offsets: string, now = new Date()): Date[] {
  return [...new Set(parseOffsets(offsets))].map((ms) => new Date(date.getTime() - ms)).filter((d) => d > now);
}

/** Old day settings ("3,1") → offsets ("3d,1d"), used once to carry them over. */
export const daysToOffsets = (days: string) => days.split(',').map((d) => d.trim()).filter((d) => /^\d+$/.test(d)).map((d) => `${d}d`).join(',');
