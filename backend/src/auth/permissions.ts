// Access is organised in MODULES: one per step of the 14-step flow (rebuild brief, Part B),
// plus the records (customers, competitors, documents, reports) and admin.
// Each module has "view" and (for most) "edit", e.g. "costing.view", "costing.edit".
// Roles are named sets of these; Admin creates and changes roles on the Roles page.

export interface ModuleDef {
  key: string;
  label: string;
  view: string;        // what View allows
  edit?: string;       // what Edit allows (absent = view-only module)
  group?: 'Bid flow' | 'Orders' | 'Records' | 'Admin';
}

export const MODULES: ModuleDef[] = [
  { key: 'tenders', label: 'All tenders', view: 'See every tender (otherwise only tenders at their steps or that they are part of)' },

  { group: 'Bid flow', key: 'bid_upload', label: '1 · Upload bid', view: 'All bid details and the bid PDF (without it: bid no, item, quantity and closing date only)', edit: 'Upload bids and check the details read from the PDF; mark a bid as no-bid or cancelled' },
  { group: 'Bid flow', key: 'tech_review', label: '2 · Can we do it?', view: 'Spec checks and Tech’s decision, and the tech spec PDF', edit: 'Check each spec requirement and decide Yes / No / On hold' },
  { group: 'Bid flow', key: 'costing', label: '3 · Cost price', view: 'Cost price, BOM and margin (not for Sales)', edit: 'Enter the cost price and BOM' },
  { group: 'Bid flow', key: 'apply', label: '4 · Apply on GeM', view: 'Application documents and quoted price', edit: 'Upload the application documents and enter the quoted price' },
  { group: 'Bid flow', key: 'prebid', label: '5 · Pre-bid', view: 'Pre-bid date, place and who attended', edit: 'Record the pre-bid, or that there is none' },
  { group: 'Bid flow', key: 'tec_team', label: '6 · TEC team (Sales)', view: 'TEC date, place, project manager and Sales attendees', edit: 'Set the TEC date and place, pick the project manager and Sales attendees' },
  { group: 'Bid flow', key: 'tec_tech', label: '6 · TEC team (Tech)', view: 'Tech attendees, and the TEC date and place', edit: 'Pick the Tech attendees' },
  { group: 'Bid flow', key: 'tec_competitors', label: '7 · Competitors at TEC', view: 'Who is taking part', edit: 'Enter the competitors taking part, from the Competitors list' },
  { group: 'Bid flow', key: 'tec_outcome', label: '8 · Who qualified', view: 'Who qualified at the TEC, incl. us', edit: 'Record who qualified' },
  { group: 'Bid flow', key: 'final_prices', label: '9 · Final bidding', view: 'Final prices, L1/L2/L3 and the result (10)', edit: 'Enter the final prices (the result follows from L1)' },

  { group: 'Orders', key: 'supply_orders', label: '11 · Supply order', view: 'Supply orders and their stage', edit: 'Enter the supply order (order no., date, days to deliver, location, final BOM)' },
  { group: 'Orders', key: 'delivery', label: '12 · Delivery', view: 'Delivery documents and quantities', edit: 'Attach challan, acceptance letter, training sheet; enter delivered quantities' },
  { group: 'Orders', key: 'atp', label: '13 · ATP', view: 'Acceptance test details', edit: 'Enter the ATP and attach the drone acceptance certificate' },
  { group: 'Orders', key: 'payment', label: '14 · Payment received', view: 'Payment date, amount and bank reference', edit: 'Record the payment received' },

  { group: 'Records', key: 'customers', label: 'Customers', view: 'Customer units and their contacts', edit: 'Add and edit customers and contacts' },
  { group: 'Records', key: 'competitors', label: 'Competitors', view: 'Competitor list and history', edit: 'Add and edit competitors and their other spellings' },
  { group: 'Records', key: 'documents', label: 'Documents library', view: 'Every file across the tenders they can see' },
  { group: 'Records', key: 'reports', label: 'Reports', view: 'Win rate, pipeline, margins and other reports' },

  { group: 'Admin', key: 'users', label: 'Users & roles', view: 'See users and roles', edit: 'Add users, change roles, create and edit roles' },
];

/**
 * Which tenders a role can see (set on the Roles page):
 *   "tenders.view"      → All tenders
 *   (neither)           → Their own + any tender at a step their role can edit
 *   "tenders.own_only"  → Only their own (owner, PM, attendee, or did a step)
 */
export const VISIBILITY = {
  all: 'tenders.view',
  ownOnly: 'tenders.own_only',
} as const;

/** Every permission key, e.g. ["tenders.view", "bid_upload.view", "bid_upload.edit", …, "tenders.own_only"] */
export const ALL_PERMISSIONS: string[] = [
  ...MODULES.flatMap((m) => (m.edit ? [`${m.key}.view`, `${m.key}.edit`] : [`${m.key}.view`])),
  VISIBILITY.ownOnly,
];

export type PermissionKey = string;

const vm = (k: string) => ({ view: `${k}.view`, edit: `${k}.edit` }) as const;

/** Shorthand used in code: P.costing.edit === 'costing.edit' */
export const P = {
  tenders: { view: 'tenders.view' },
  bidUpload: vm('bid_upload'),
  techReview: vm('tech_review'),
  costing: vm('costing'),
  apply: vm('apply'),
  prebid: vm('prebid'),
  tecTeam: vm('tec_team'),
  tecTech: vm('tec_tech'),
  tecCompetitors: vm('tec_competitors'),
  tecOutcome: vm('tec_outcome'),
  finalPrices: vm('final_prices'),
  supplyOrders: vm('supply_orders'),
  delivery: vm('delivery'),
  atp: vm('atp'),
  payment: vm('payment'),
  customers: vm('customers'),
  competitors: vm('competitors'),
  documents: { view: 'documents.view' },
  reports: { view: 'reports.view' },
  users: vm('users'),
} as const;

/** Which modules' Edit acts on a tender at each step (1–14). Step 10 (result) is automatic. */
export const STEP_MODULES: Record<number, string[]> = {
  1: ['bid_upload'],
  2: ['tech_review'],
  3: ['costing'],
  4: ['apply'],
  5: ['prebid'],
  6: ['tec_team', 'tec_tech'],
  7: ['tec_competitors'],
  8: ['tec_outcome'],
  9: ['final_prices'],
  11: ['supply_orders'],
  12: ['delivery'],
  13: ['atp'],
  14: ['payment'],
};

/**
 * Old module keys (10-step flow) → new ones, used once to carry custom roles over.
 * Built-in roles are reset to the Part D defaults instead.
 */
export const LEGACY_KEYS: Record<string, string[]> = {
  bid_prep: ['prebid'],
  quotation: ['apply'],
  team: ['tec_tech'],
  tec: ['tec_team', 'tec_competitors'],
  orders: ['supply_orders'],
};

const both = (...keys: string[]) => keys.flatMap((k) => [`${k}.view`, `${k}.edit`]);
const view = (...keys: string[]) => keys.map((k) => `${k}.view`);

/** Default roles (rebuild brief, Part D). Admin always has everything and can't be edited. */
export const DEFAULT_ROLES: Record<string, string[]> = {
  Admin: ALL_PERMISSIONS.filter((k) => k !== VISIBILITY.ownOnly), // sees all tenders
  // Sales: steps 1, 4, 5, 6 (PM + Sales attendees), 7, 8, 9, 11, 12, 13; customers; competitors.
  // Sees everything on their tenders except cost price, BOM cost and margin.
  Sales: [
    VISIBILITY.ownOnly,
    ...both('bid_upload', 'apply', 'prebid', 'tec_team', 'tec_competitors', 'tec_outcome', 'final_prices',
      'supply_orders', 'delivery', 'atp', 'customers', 'competitors'),
    ...view('tech_review', 'tec_tech', 'payment', 'documents', 'reports'),
  ],
  // Tech: steps 2, 3, 6 (Tech attendees only), 13. Sees only the tech spec plus bid no., item,
  // quantity and closing date/time (and the TEC date and place, to attend it).
  Tech: [
    ...both('tech_review', 'costing', 'tec_tech', 'atp'),
  ],
  // Accounts (new): step 14; sees supply orders and payments
  Accounts: [
    VISIBILITY.all,
    ...view('supply_orders', 'delivery', 'atp'),
    ...both('payment'),
  ],
};
