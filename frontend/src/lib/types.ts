// Shapes the API returns. Fields a role may not see arrive as null or [] (the API removes them).

export type TenderState = 'OPEN' | 'NO_BID' | 'WON' | 'LOST' | 'CANCELLED';
export type StepStatus = 'done' | 'now' | 'optional' | 'locked' | 'skipped' | 'closed';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  role: string;
  mustChangePassword?: boolean;
  permissions: string[];
}

export interface Employee {
  id: string;
  name: string;
  email?: string;
  phone?: string | null;
  isActive?: boolean;
  role: { id?: string; name: string };
}

export interface NextAction { step: number; who: string; text: string; blocked: string | null }

/** One row of GET /tenders (Bids, Tech desk, Evaluation). */
export interface TenderRow {
  id: string;
  bidNo: string;
  customerName: string | null;
  organisation: string | null;
  itemCategory: string | null;
  quantity: number | null;
  bidEndDate: string | null;
  emdAmount: string | null;
  reverseAuction: boolean | null;
  appliedAt: string | null;
  prebidDateTime: string | null;
  prebidVenue: string | null;
  prebidHeld: boolean | null;
  prebidAttending: boolean | null;
  currentStep: number;
  state: TenderState;
  onHold: boolean;
  tecDateTime: string | null;
  tecVenue: string | null;
  qualified: boolean | null;
  quotedPrice: string | null;
  costPrice: string | null;
  noBidReason: string | null;
  lostReason: string | null;
  createdAt: string;
  updatedAt: string;
  owner: { id: string; name: string } | null;
  tec: { pm: boolean; sales: number; tech: number };
  competitorCount: number;
  ourRank: number | null;
  atStepSince: string;
  daysLeft: number | null;
  urgency: 'red' | 'amber' | 'none';
  atRisk: boolean;
  next: NextAction;
}

export interface TenderDocument {
  id: string;
  type: 'BID_DOCUMENT' | 'TECH_SPEC' | 'BID_SUBMISSION' | 'TEC_DOCUMENT' | 'ORDER_DOCUMENT' | 'OTHER'
    | 'DELIVERY_CHALLAN' | 'ACCEPTANCE_LETTER' | 'TRAINING_SHEET' | 'ATP_CERTIFICATE';
  stage?: 'BID' | 'TEC' | 'ORDER' | 'DELIVERY' | 'ATP';
  title: string | null;
  fileName: string;
  mimeType: string | null;
  size: number | null;
  uploadedAt: string;
  uploadedBy?: { name: string };
  duplicateOf?: string | null; // same file already uploaded on this tender (name of the earlier copy)
}

export interface StepRow {
  n: number;
  title: string;
  who: string;
  tab: 'bid' | 'tec' | 'final' | 'order';
  status: StepStatus;
  done: { by: string; at: string; outcome: unknown } | null;
}

export interface SpecRow { text: string; result: 'MET' | 'NOT_MET' | 'DEVIATION'; note: string | null }

export interface BidderRow {
  id: string;
  competitorId: string;
  isUs: boolean;
  qualified: boolean | null;
  finalPrice: string | null;
  rank: number | null;
  competitor: { id: string; name: string; isOurCompany: boolean; type: string };
}

export interface Contact { id: string; role: 'CO' | 'TWO_IC' | 'PROJECT_OFFICER' | 'OTHER'; name: string; phone: string | null; email: string | null }

/** GET /tenders/:id */
export interface Tender extends Omit<TenderRow, 'tec' | 'competitorCount' | 'ourRank' | 'atStepSince'> {
  ownerId: string | null;
  bidReleaseDate: string | null;
  bidOpeningAt: string | null;
  offerValidityDays: number | null;
  epbgPercent: string | null;
  epbgDuration: number | null;
  ministry: string | null;
  department: string | null;
  customerAddress: string | null;
  customer: { id: string; unitName: string; organisation: string | null; contacts: Contact[] } | null;
  disqualifyReason: string | null;
  prebidSkipReason: string | null;
  prebidAttendees: { user: { id: string; name: string } }[];
  prebidOtherAttendees: string[];
  projectManager: { id: string; name: string } | null;
  tecAttendees: { side: 'TECH' | 'SALES'; user: { id: string; name: string } }[];
  tecOtherTech: string[];
  tecOtherSales: string[];
  documents: TenderDocument[];
  techDecisions: { decision: 'YES' | 'NO' | 'ON_HOLD'; reason: string | null; reviewOn: string | null; createdAt: string; decidedBy: { name: string } }[];
  specRequirements: SpecRow[];
  bomItems: { description: string; make: string | null; quantity: number; unitCost: string | null }[];
  competitors: BidderRow[];
  steps: StepRow[];
  supplyOrder: {
    id: string; orderNo: string | null; orderDate: string; daysToDeliver: number; deliverBy: string; dispatchBy: string | null;
    deliveryCity: string | null; deliveryState: string | null; stage: OrderStage; erpBomName: string | null;
    atp: { at: string | null; location: string | null; completedAt: string | null } | null;
    payment: { receivedOn: string } | null; delivery: { doneAt: string | null } | null;
  } | null;
  /** Admin corrections on finished steps (sent to Admin only) */
  stepLogs?: { id: string; step: number; field: string | null; oldValue: unknown; newValue: unknown; reason: string | null; at: string; byUser: { name: string } }[];
}

// ── supply orders (steps 11–14) ──

export type OrderStage = 'SUPPLY_ORDER' | 'DELIVERY' | 'ATP' | 'COMPLETED' | 'PAYMENT_RECEIVED';
export const ORDER_STAGES: { id: OrderStage; label: string }[] = [
  { id: 'SUPPLY_ORDER', label: 'Supply order' }, { id: 'DELIVERY', label: 'Delivery' }, { id: 'ATP', label: 'ATP' },
  { id: 'COMPLETED', label: 'Completed' }, { id: 'PAYMENT_RECEIVED', label: 'Payment received' },
];
export const ORDER_PILL: Record<OrderStage, string> = {
  SUPPLY_ORDER: 'pill p-warn', DELIVERY: 'pill p-info', ATP: 'pill p-info', COMPLETED: 'pill p-good', PAYMENT_RECEIVED: 'pill p-good',
};

export interface OrderRow {
  id: string; orderNo: string | null; orderDate: string; daysToDeliver: number; deliverBy: string; dispatchBy: string | null;
  deliveryCity: string | null; deliveryState: string | null; erpBomName: string | null; erpLink: string | null;
  stage: OrderStage; stageLabel: string; deliverByDays: number | null; dispatchByDays: number | null;
  atpAt: string | null; paidOn: string | null; next: { who: string; text: string };
  tender: { id: string; bidNo: string; customerName: string | null; itemCategory: string | null; quantity: number | null; owner: { id: string; name: string } | null };
}
export interface WonBid { id: string; bidNo: string; customerName: string | null; customerAddress: string | null; itemCategory: string | null; quantity: number | null }

export interface DeliveryLine { id?: string; section: string; item: string; orderedQty: number; deliveredQty: number | null }

export interface Order {
  id: string; orderNo: string | null; orderDate: string; daysToDeliver: number; deliverBy: string; dispatchBy: string | null; transitDays: number | null;
  deliveryCity: string | null; deliveryState: string | null; erpBomName: string | null; erpLink: string | null; erpSyncedAt: string | null; erpError: string | null;
  stage: OrderStage; stageLabel: string; step: number; deliverByDays: number | null; dispatchByDays: number | null;
  next: { who: string; text: string }; deliveryMissing: string[]; atpMissing: string[];
  orderValue: string | null;
  tender: { id: string; bidNo: string; customerName: string | null; customerAddress: string | null; itemCategory: string | null; quantity: number | null; state: TenderState; owner: { id: string; name: string } | null };
  delivery: { id: string; doneAt: string | null; lines: DeliveryLine[] } | null;
  atp: { at: string | null; location: string | null; techTeam: string[]; salesTeam: string[]; dronesTested: number | null; dronesPassed: number | null; completedAt: string | null } | null;
  payment: { receivedOn: string; amount?: string; bankRef?: string; recordedBy?: { name: string } } | null;
  calendarEvents: { kind: string; googleEventId: string | null; syncError: string | null }[];
  documents: TenderDocument[];
}

// ── labels ──

export const STATE_LABEL: Record<TenderState, string> = {
  OPEN: 'Open', NO_BID: 'No-bid', WON: 'Won', LOST: 'Lost', CANCELLED: 'Cancelled',
};
export const STATE_PILL: Record<TenderState, string> = {
  OPEN: 'pill p-info', NO_BID: 'pill p-mute', WON: 'pill p-good', LOST: 'pill p-bad', CANCELLED: 'pill p-mute',
};
export const STEP_TITLES = [
  '', 'Upload bid and tech spec', 'Can we do it?', 'Cost price', 'Apply on GeM', 'Pre-bid', 'TEC team', 'Competitors taking part',
  'Who qualified at TEC', 'Final bidding', 'Result', 'Supply order', 'Delivery', 'ATP', 'Payment received',
];
export const SPEC_LABEL: Record<SpecRow['result'], string> = { MET: 'Met', NOT_MET: 'Not met', DEVIATION: 'Deviation' };
export const CONTACT_ROLE: Record<Contact['role'], string> = {
  CO: 'Commanding Officer', TWO_IC: '2IC', PROJECT_OFFICER: 'Project officer', OTHER: 'Other',
};

// ── formatting helpers ──
/** Indian format: ₹23,45,67,890; negatives as −₹22,000 */
export const inr = (v: string | number | null | undefined) =>
  v == null || v === '' ? '—' : `${Number(v) < 0 ? '−' : ''}₹${Math.abs(Number(v)).toLocaleString('en-IN')}`;
// One date format everywhere, always in IST: "18 Dec 2026" / "18 Dec 2026, 2:00 pm IST"
export { fmtDate, fmtDateTime, fmtShort } from './ist';
export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
/** "Today", "1 day", "3 days" since a moment */
export const waited = (since: string | null | undefined) => {
  if (!since) return '—';
  const d = Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000);
  return d <= 0 ? 'Today' : `${d} day${d === 1 ? '' : 's'}`;
};
export const daysLeftLabel = (d: number | null) =>
  d == null ? '' : d < 0 ? 'Closed' : d === 0 ? 'Closes today' : `${d}d left`;
