export type TenderStatus =
  | 'DRAFT' | 'PENDING_TECH_REVIEW' | 'ON_HOLD' | 'NOT_BIDDING' | 'BID_PREPARATION'
  | 'QUOTATION' | 'COSTING' | 'TEAM_ASSIGNMENT' | 'TEC' | 'TEC_OUTCOME' | 'RESULT_AWAITED'
  | 'DISQUALIFIED' | 'WON' | 'LOST' | 'ORDER_RECEIVED';

export const STATUS_LABEL: Record<TenderStatus, string> = {
  DRAFT: 'Draft',
  PENDING_TECH_REVIEW: 'Pending tech review',
  ON_HOLD: 'On hold',
  NOT_BIDDING: 'Not bidding',
  BID_PREPARATION: 'Bid participation',
  QUOTATION: 'Quotation',
  COSTING: 'Cost price',
  TEAM_ASSIGNMENT: 'Team assignment',
  TEC: 'TEC',
  TEC_OUTCOME: 'TEC outcome',
  RESULT_AWAITED: 'Final prices',
  DISQUALIFIED: 'Disqualified at TEC',
  WON: 'Won',
  LOST: 'Lost',
  ORDER_RECEIVED: 'Order received',
};

/** Harbor pill classes per status (the label always says the status too). */
export const STATUS_BADGE: Record<TenderStatus, string> = {
  DRAFT: 'pill p-mute',
  PENDING_TECH_REVIEW: 'pill p-warn',
  ON_HOLD: 'pill p-warn',
  NOT_BIDDING: 'pill p-mute',
  BID_PREPARATION: 'pill p-info',
  QUOTATION: 'pill p-info',
  COSTING: 'pill p-warn',
  TEAM_ASSIGNMENT: 'pill p-warn',
  TEC: 'pill p-info',
  TEC_OUTCOME: 'pill p-info',
  RESULT_AWAITED: 'pill p-info',
  DISQUALIFIED: 'pill p-bad',
  WON: 'pill p-good',
  LOST: 'pill p-bad',
  ORDER_RECEIVED: 'pill p-good',
};

/** Who has to act next. */
export const NEXT_OWNER: Record<TenderStatus, string> = {
  DRAFT: 'Sales',
  PENDING_TECH_REVIEW: 'Tech',
  ON_HOLD: 'Tech',
  NOT_BIDDING: '—',
  BID_PREPARATION: 'Sales',
  QUOTATION: 'Sales',
  COSTING: 'Tech',
  TEAM_ASSIGNMENT: 'Tech',
  TEC: 'Sales',
  TEC_OUTCOME: 'Sales',
  RESULT_AWAITED: 'Sales',
  DISQUALIFIED: '—',
  WON: 'Sales (order)',
  LOST: '—',
  ORDER_RECEIVED: '—',
};

/** Green for a won tender, red for one that ended without an order; otherwise the normal blue. */
export const OUTCOME_TONE: Partial<Record<TenderStatus, 'won' | 'lost'>> = {
  WON: 'won', ORDER_RECEIVED: 'won', LOST: 'lost', DISQUALIFIED: 'lost', NOT_BIDDING: 'lost',
};

export const CLOSED: TenderStatus[] = ['NOT_BIDDING', 'DISQUALIFIED', 'LOST', 'ORDER_RECEIVED'];
export const WAITING_ON_TECH: TenderStatus[] = ['PENDING_TECH_REVIEW', 'COSTING', 'TEAM_ASSIGNMENT'];

/** The 10 steps, and which one each status sits at (for the step tracker). */
export const STAGES = ['Upload', 'Tech review', 'Bid participation', 'Quotation', 'Cost price', 'TEC team', 'TEC', 'TEC outcome', 'Final prices', 'Order'];
/** Module whose View permission shows each stage's details (same order as STAGES). */
export const STAGE_MODULE = ['bid_upload', 'tech_review', 'bid_prep', 'quotation', 'costing', 'team', 'tec', 'tec_outcome', 'final_prices', 'orders'];
export const STAGE_INDEX: Record<TenderStatus, number> = {
  DRAFT: 0, PENDING_TECH_REVIEW: 1, ON_HOLD: 1, NOT_BIDDING: 1, BID_PREPARATION: 2,
  QUOTATION: 3, COSTING: 4, TEAM_ASSIGNMENT: 5, TEC: 6, TEC_OUTCOME: 7, DISQUALIFIED: 7,
  RESULT_AWAITED: 8, WON: 8, LOST: 8, ORDER_RECEIVED: 9,
};

/** Dashboard filter order. */
export const STATUS_TABS: TenderStatus[] = [
  'PENDING_TECH_REVIEW', 'BID_PREPARATION', 'QUOTATION', 'COSTING', 'TEAM_ASSIGNMENT',
  'TEC', 'TEC_OUTCOME', 'RESULT_AWAITED', 'WON', 'ORDER_RECEIVED', 'ON_HOLD', 'NOT_BIDDING', 'DISQUALIFIED', 'LOST',
];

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

export interface TenderRow {
  id: string;
  bidNo: string;
  customerName: string | null;
  itemCategory: string | null;
  quantity: number | null;
  bidEndDate: string | null;
  status: TenderStatus;
  owner?: { id: string; name: string } | null;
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

// Full tender as returned by GET /tenders/:id (Decimal fields arrive as strings)
export interface Tender extends TenderRow {
  ownerId: string | null;
  bidReleaseDate: string | null;
  emdAmount: string | null;
  epbgPercent: string | null;
  epbgDuration: number | null;
  customerAddress: string | null;
  prebidDateTime: string | null;
  prebidVenue: string | null;
  quotedPrice: string | null;
  costPrice: string | null;
  tecDateTime: string | null;
  tecVenue: string | null;
  qualified: boolean | null;
  disqualifyReason: string | null;
  tecAttendees: { side: 'TECH' | 'SALES'; user: { id: string; name: string } }[];
  secondInChargeName: string | null;
  secondInChargePhone: string | null;
  coName: string | null;
  coPhone: string | null;
  prebidAttending: boolean | null;
  prebidSkipReason: string | null;
  prebidAttendees: { user: { id: string; name: string } }[];
  prebidOtherAttendees: string[]; // not employees, names only
  projectManager: { id: string; name: string } | null;
  teamMembers: { user: { id: string; name: string } }[];
  tecOtherTech: string[]; // Tech-side TEC attendees who aren't employees
  tecOtherSales: string[]; // Sales-side TEC attendees who aren't employees
  documents: TenderDocument[];
  techDecisions: { decision: string; reason: string | null; reviewOn: string | null; createdAt: string; decidedBy: { name: string } }[];
  bomItems: { description: string; make: string | null; quantity: number; unitCost: string | null }[];
  bidResults: { bidderName: string; isOurCompany: boolean; qualified: boolean; attendedTec: boolean; finalPrice: string | null; rank: number | null }[];
  order: { orderNo?: string | null; orderDate: string; durationMonths: number; deliveryDate: string } | null;
  /** Admin corrections on finished steps (sent to Admin only) */
  stepLogs?: { id: string; step: number; field: string | null; oldValue: unknown; newValue: unknown; reason: string | null; at: string; byUser: { name: string } }[];
}

// ── formatting helpers ──
/** Indian format: ₹23,45,67,890; negatives as −₹22,000 */
export const inr = (v: string | number | null | undefined) =>
  v == null || v === '' ? '—' : `${Number(v) < 0 ? '−' : ''}₹${Math.abs(Number(v)).toLocaleString('en-IN')}`;
// One date format everywhere, always in IST: "18 Dec 2026" / "18 Dec 2026, 2:00 pm IST"
export { fmtDate, fmtDateTime } from './ist';
export const daysUntil = (v: string | null | undefined) =>
  v ? Math.ceil((new Date(v).getTime() - Date.now()) / 86_400_000) : null;
export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
