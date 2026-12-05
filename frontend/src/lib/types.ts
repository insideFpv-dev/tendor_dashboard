export type TenderStatus =
  | 'DRAFT' | 'PENDING_TECH_REVIEW' | 'ON_HOLD' | 'NOT_BIDDING' | 'BID_PREPARATION'
  | 'QUOTATION' | 'COSTING' | 'TEAM_ASSIGNMENT' | 'RESULT_AWAITED'
  | 'DISQUALIFIED' | 'WON' | 'LOST' | 'ORDER_RECEIVED';

export const STATUS_LABEL: Record<TenderStatus, string> = {
  DRAFT: 'Draft',
  PENDING_TECH_REVIEW: 'Pending tech review',
  ON_HOLD: 'On hold',
  NOT_BIDDING: 'Not bidding',
  BID_PREPARATION: 'Bid preparation',
  QUOTATION: 'Quotation',
  COSTING: 'Costing',
  TEAM_ASSIGNMENT: 'Team assignment',
  RESULT_AWAITED: 'Result awaited',
  DISQUALIFIED: 'Disqualified',
  WON: 'Won',
  LOST: 'Lost',
  ORDER_RECEIVED: 'Order received',
};

/** Dashboard tab order. */
export const STATUS_TABS: TenderStatus[] = [
  'PENDING_TECH_REVIEW', 'BID_PREPARATION', 'QUOTATION', 'COSTING', 'TEAM_ASSIGNMENT',
  'RESULT_AWAITED', 'WON', 'ORDER_RECEIVED', 'ON_HOLD', 'NOT_BIDDING', 'DISQUALIFIED', 'LOST',
];

export interface AuthUser {
  id: string;
  name: string;
  role: string;
  permissions: string[];
}

export interface Employee {
  id: string;
  name: string;
  role: { name: string };
}

export interface TenderRow {
  id: string;
  bidNo: string;
  customerName: string | null;
  itemCategory: string | null;
  quantity: number | null;
  bidEndDate: string | null;
  status: TenderStatus;
}

// Full tender as returned by GET /tenders/:id (Decimal fields arrive as strings)
export interface Tender extends TenderRow {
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
  documents: { id: string; type: string; fileName: string; fileUrl: string }[];
  techDecisions: { decision: string; reason: string | null; reviewOn: string | null; createdAt: string; decidedBy: { name: string } }[];
  bomItems: { description: string; make: string | null; quantity: number; unitCost: string | null }[];
  bidResults: { bidderName: string; isOurCompany: boolean; finalPrice: string | null; rank: number | null }[];
  order: { orderDate: string; durationMonths: number; deliveryDate: string } | null;
}
