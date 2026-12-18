// Shapes the API returns. Fields a role may not see arrive as null or [] (the API removes them).

export type TenderState = 'OPEN' | 'NO_BID' | 'WON' | 'WON_MATCHED' | 'LOST' | 'DISQUALIFIED' | 'CANCELLED';
export const isWon = (s: TenderState) => s === 'WON' || s === 'WON_MATCHED';
export type StepStatus = 'done' | 'now' | 'todo' | 'optional' | 'locked' | 'skipped' | 'closed';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  role: string;
  realRole?: string;
  roles?: string[];
  mustChangePassword?: boolean;
  accessUntil?: string | null;
  permissions: string[];
  /** Admin is previewing as this role (read-only) */
  viewAs?: { roleId: string; role: string } | null;
}

export interface Employee {
  id: string;
  name: string;
  email?: string;
  phone?: string | null;
  isActive?: boolean;
  role: { id?: string; name: string };
  extraRoles?: { id: string; name: string }[];
  accessUntil?: string | null;
}

export interface NextAction { step: number; who: string; text: string; blocked: string | null }

/** One row of GET /tenders (Bids, Tech desk, Evaluation). */
export interface TenderRow {
  id: string;
  projectManagerId?: string | null; // Sales project manager, set with the TEC team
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
  coWorkers?: { userId: string; user: { id: string; name: string } }[];
  currentStep: number;
  state: TenderState;
  onHold: boolean;
  tecDateTime: string | null; // TEC first day (date only)
  tecDateTo?: string | null; // TEC last day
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
  noBidCategory?: string | null;
  lossCategory?: string | null;
  openQueries?: number | null;
  nextReplyDue?: string | null;
  representationPending?: boolean | null;
  matchingPending?: boolean | null;
  hasOrder?: boolean;
  techAssignee?: { id: string; name: string } | null;
}

export interface TenderDocument {
  id: string;
  type: 'BID_DOCUMENT' | 'TECH_SPEC' | 'BID_SUBMISSION' | 'PREBID_MOM' | 'TEC_DOCUMENT' | 'ORDER_DOCUMENT' | 'OTHER'
    | 'DELIVERY_CHALLAN' | 'ACCEPTANCE_LETTER' | 'TRAINING_SHEET' | 'ATP_CERTIFICATE' | 'ATP_PHOTO'
    | 'PERFORMANCE_CERTIFICATE' | 'EPBG_DOCUMENT' | 'INVOICE_DOCUMENT' | 'CRAC_CERTIFICATE' | 'PAYMENT_DOCUMENT' | 'CORRIGENDUM' | 'REPRESENTATION_LETTER' | 'BUYER_LETTER';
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

export interface BidItem { id: string; position: number; item: string; unit: string; qty: number; costPerUnit: string | null; quotedPerUnit: string | null; finalPerUnit: string | null }

/** GET /tenders/:id */
export type SpecKey =
  | 'rangeKm' | 'flightTimeMin' | 'payloadKg' | 'weightKg' | 'maxSpeedKmph'
  | 'altitudeM' | 'windKmph' | 'tempMinC' | 'tempMaxC' | 'warrantyYears' | 'ipRating';
export interface SpecValue { value: number | string; bound?: '≥' | '≤'; line?: string }
/** Standard specs read from the tech specification (backend documents/spec-parser.ts). */
export type Specs = Partial<Record<SpecKey, SpecValue>> & { edited?: boolean };
export type SpecsStatus = 'READING' | 'DONE' | 'NONE' | 'FAILED';

export interface Tender extends Omit<TenderRow, 'tec' | 'competitorCount' | 'ourRank' | 'atStepSince'> {
  ownerId: string | null;
  specs?: Specs | null;
  specsStatus?: SpecsStatus | null;
  appDriveUrl?: string | null;
  appDriveSyncedAt?: string | null;
  appDriveError?: string | null;
  bidReleaseDate: string | null;
  bidOpeningAt: string | null;
  offerValidityDays: number | null;
  deliveryDays: number | null;
  epbgPercent: string | null;
  epbgDuration: number | null;
  ministry: string | null;
  department: string | null;
  customerAddress: string | null;
  customer: { id: string; unitName: string; organisation: string | null; contacts: Contact[] } | null;
  disqualifyReason: string | null;
  prebidSkipReason: string | null;
  prebidMinutes?: string | null;
  prebidAttendees: { user: { id: string; name: string } }[];
  prebidOtherAttendees: string[];
  projectManager: { id: string; name: string } | null;
  tecAttendees: { side: 'TECH' | 'SALES'; user: { id: string; name: string } }[];
  tecOtherTech: string[];
  tecOtherSales: string[];
  /** Whether each half of the TEC team is in (shown to both sides, even when the other half's names are hidden) */
  tecSides?: { sales: boolean; tech: boolean };
  documents: TenderDocument[];
  techDecisions: { decision: 'YES' | 'NO' | 'ON_HOLD'; reason: string | null; reviewOn: string | null; createdAt: string; decidedBy: { name: string } }[];
  specRequirements: SpecRow[];
  bomItems: { description: string; make: string | null; quantity: number; unitCost: string | null }[];
  competitors: BidderRow[];
  steps: StepRow[];
  emdExempt: boolean;
  autoExtendDays: number | null;
  noBidCategory: string | null;
  lossCategory: string | null;
  cancelledOn: string | null;
  cancelReason: string | null;
  items: BidItem[];
  corrigenda: { id: string; issuedOn: string; summary: string; newBidEnd: string | null; newBidOpening: string | null; specChanged: boolean }[];
  queries: { id: string; receivedAt: string; question: string; replyDue: string; reply: string | null; repliedAt: string | null; ownerId: string | null }[] | null;
  raResult: { at: string | null; madeRa: boolean | null; startPrice: string | null; finalPrice: string | null; closingRank: number | null } | null;
  matchingOffer: { receivedOn: string; preference: 'MSE' | 'MII_CLASS1'; priceToMatch: string | null; respondBy: string; decision: 'ACCEPT' | 'DECLINE' | null; quantityAwarded: number | null } | null;
  representation: { disqualifiedOn: string; reason: string; deadline: string | null; filedOn: string | null; outcome: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'NOT_FILED' } | null;
  supplyOrder: {
    id: string; orderNo: string | null; orderDate: string; daysToDeliver: number; deliverBy: string; dispatchBy: string | null;
    deliveryCity: string | null; deliveryState: string | null; stage: OrderStage; erpBomName: string | null;
    atp: { at: string | null; location: string | null; completedAt: string | null } | null;
    payments?: { receivedOn: string }[]; delivery: { doneAt: string | null } | null; epbg: { id: string } | null;
  } | null;
  activityLogs?: { id: string; action: string; createdAt: string; user: { name: string } | null; details?: unknown }[];
  coWorkers?: { userId: string; user: { id: string; name: string } }[];
  techAssignee?: { id: string; name: string } | null;
  /** Gate passes: whether each TEC attendee's ID is on file (by user id) */
  entryPass?: Record<string, 'ON_FILE' | 'MISSING'>;
  /** Admin corrections on finished steps (sent to Admin only) */
  stepLogs?: { id: string; step: number; field: string | null; oldValue: unknown; newValue: unknown; reason: string | null; at: string; byUser: { name: string } }[];
}

// ── supply orders (steps 11–16) ──

export type OrderStage = 'SUPPLY_ORDER' | 'DELIVERY' | 'ATP' | 'COMPLETED' | 'INVOICED' | 'PAYMENT_RECEIVED';
export const ORDER_STAGES: { id: OrderStage; label: string }[] = [
  { id: 'SUPPLY_ORDER', label: 'Supply Order' }, { id: 'DELIVERY', label: 'Delivery' }, { id: 'ATP', label: 'ATP' },
  { id: 'COMPLETED', label: 'Completed' }, { id: 'INVOICED', label: 'Invoiced' }, { id: 'PAYMENT_RECEIVED', label: 'Paid' },
];
export const ORDER_PILL: Record<OrderStage, string> = {
  SUPPLY_ORDER: 'pill p-warn', DELIVERY: 'pill p-info', ATP: 'pill p-info', COMPLETED: 'pill p-good', INVOICED: 'pill p-info', PAYMENT_RECEIVED: 'pill p-good',
};

export interface OrderRow {
  id: string; orderNo: string | null; orderDate: string; daysToDeliver: number; deliverBy: string; dispatchBy: string | null;
  deliveryCity: string | null; deliveryState: string | null; erpBomName: string | null; erpLink: string | null;
  stage: OrderStage; stageLabel: string; deliverByDays: number | null; dispatchByDays: number | null;
  atpAt: string | null; paidOn: string | null; next: { who: string; text: string };
  quantity?: number | null; gemContractNo?: string | null; epbgDone?: boolean; warrantyEndsOn?: string | null; lotsDelivered?: number; lots?: number;
  bom?: { sections: number; items: number; units: number; file: boolean };
  tender: { id: string; bidNo: string; customerName: string | null; itemCategory: string | null; quantity: number | null; owner: { id: string; name: string } | null };
}
export interface WonBid { id: string; bidNo: string; customerName: string | null; customerAddress: string | null; itemCategory: string | null; quantity: number | null }

export interface DeliveryLine { id?: string; section: string; item: string; orderedQty: number; deliveredQty: number | null; /** name when loaded, so a rename keeps the delivered quantity */ key?: string }

export interface Order {
  id: string; orderNo: string | null; orderDate: string; daysToDeliver: number; deliverBy: string; dispatchBy: string | null; transitDays: number | null;
  deliveryCity: string | null; deliveryState: string | null; erpBomName: string | null; erpLink: string | null; erpSyncedAt: string | null; erpError: string | null;
  stage: OrderStage; stageLabel: string; step: number; deliverByDays: number | null; dispatchByDays: number | null;
  next: { who: string; text: string }; deliveryMissing: string[]; atpMissing: string[];
  orderValue: string | null;
  quantity: number | null; gemContractNo: string | null; warrantyMonths: number | null; warrantyEndsOn: string | null; warrantyStartsOn?: string | null; warrantyNote?: string | null;
  awardedQty: number | null; deliveredQty: number | null;
  epbg: { number?: string; bank?: string; amount?: string; submittedOn: string; validUntil: string; docId?: string | null } | null;
  epbgSuggested: number | null; epbgValidMonths: number | null;
  invoice: { cracDate?: string; invoiceNo?: string; invoiceDate: string; expectedPaymentOn?: string | null; docId?: string | null; amount?: string | number | null } | null;
  cracDue: string | null;
  cracExpectedOn?: string | null;
  cracOn?: string | null;
  cracNumber?: string | null;
  consignments: { id: string; lot: number; dispatchDate: string | null; qty: number; challanDocId: string | null; status: 'PLANNED' | 'DISPATCHED' | 'DELIVERED'; deliveredOn: string | null }[];
  extensions: { id: string; requestedOn: string; newDeliverBy: string; approved: boolean | null; ldPercent: string | null; ldAmount: string | null; note: string | null }[];
  quantityChanges: { id: string; changedOn: string; qtyBefore: number; qtyAfter: number; newDeliverBy: string | null }[];
  tender: { id: string; bidNo: string; customerName: string | null; customerAddress: string | null; itemCategory: string | null; quantity: number | null; state: TenderState; owner: { id: string; name: string } | null };
  delivery: { id: string; doneAt: string | null; lines: DeliveryLine[] } | null;
  atp: { at: string | null; location: string | null; techTeam: string[]; salesTeam: string[]; dronesTested: number | null; dronesPassed: number | null; failureNote?: string | null; completedAt: string | null; perfCertRequestedOn?: string | null; perfCertDocId?: string | null; perfCertFollowUpOn?: string | null; perfCertReceivedOn?: string | null; perfCertNote?: string | null } | null;
  payments: PaymentRec[];
  settlement: { cash: number; accepted: number; pending: number; balance: number | null; settled: boolean } | null;
  invoiceTotal: number | null;
  calendarEvents: { kind: string; googleEventId: string | null; syncError: string | null }[];
  documents: TenderDocument[];
  activityLogs?: { id: string; action: string; createdAt: string; user: { name: string } | null; details?: unknown }[];
  /** Gate passes for the ATP team, by name */
  entryPass?: Record<string, { userId: string | null; status: 'ON_FILE' | 'MISSING' | 'UNKNOWN' }>;
}

export interface PaymentRec {
  id: string; receivedOn: string; amount?: string; bankRef?: string; recordedBy?: { name: string }; docIds?: string[];
  deductions?: { id: string; type: 'TDS' | 'GST_TDS' | 'LD' | 'OTHER'; amount: string; status: 'PENDING' | 'ACCEPTED'; note: string | null }[];
}

// ── labels ──

export const STATE_LABEL: Record<TenderState, string> = {
  OPEN: 'Open', NO_BID: 'No-Bid', WON: 'Won', WON_MATCHED: 'Won (Matched L1)', LOST: 'Lost', DISQUALIFIED: 'Disqualified', CANCELLED: 'Cancelled',
};
export const STATE_PILL: Record<TenderState, string> = {
  OPEN: 'pill p-info', NO_BID: 'pill p-bad', WON: 'pill p-good', WON_MATCHED: 'pill p-good', LOST: 'pill p-bad', DISQUALIFIED: 'pill p-bad', CANCELLED: 'pill p-bad',
};
export const STEPS_TOTAL = 16;
export const STEP_TITLES = [
  '', 'Upload Bid and Items', 'Feasibility', 'Cost Price', 'Apply on GeM', 'Pre-Bid', 'TEC Team', 'Competitors',
  'Clarifications and Qualifications', 'Reverse Auction and Final Prices', 'Result', 'Supply Order', 'ePBG', 'Delivery', 'ATP',
  'CRAC and Invoice', 'Payment Received',
];
export const NO_BID_CATEGORY: Record<string, string> = {
  NOT_FEASIBLE: 'Not Feasible', LOW_MARGIN: 'Low Margin', ELIGIBILITY: 'Eligibility', TIMELINE: 'Timeline', OTHER: 'Other',
};
export const SPEC_LABEL: Record<SpecRow['result'], string> = { MET: 'Met', NOT_MET: 'Not Met', DEVIATION: 'Deviation' };
export const CONTACT_ROLE: Record<Contact['role'], string> = {
  CO: 'Commanding Officer', TWO_IC: '2IC', PROJECT_OFFICER: 'Project Officer', OTHER: 'Other',
};

// ── formatting helpers ──
/** Indian format: ₹23,45,67,890; negatives as −₹22,000 */
export const inr = (v: string | number | null | undefined) =>
  v == null || v === '' ? '—' : `${Number(v) < 0 ? '−' : ''}₹${Math.abs(Number(v)).toLocaleString('en-IN')}`;
// One date format everywhere, always in IST, 24-hour: "18 Dec 2026" / "18 Dec 2026 14:00 IST"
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
  d == null ? '' : d < 0 ? 'Closed' : d === 0 ? 'Closes Today' : `${d}d left`;

/** Fills lists the page expects, so an older API (not yet migrated/rebuilt) can't crash the page. */
export const tenderDefaults = (t: Tender | null): Tender | null =>
  t && { ...t, items: t.items ?? [], corrigenda: t.corrigenda ?? [], documents: t.documents ?? [], competitors: t.competitors ?? [], steps: t.steps ?? [] };
export const orderDefaults = (o: Order | null): Order | null =>
  o && { ...o, consignments: o.consignments ?? [], extensions: o.extensions ?? [], quantityChanges: o.quantityChanges ?? [], documents: o.documents ?? [], calendarEvents: o.calendarEvents ?? [], payments: o.payments ?? [] };
