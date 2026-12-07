// Access is organised in MODULES, one per part of the bid flow.
// Each module has a "view" and (for most) an "edit" permission, e.g. "costing.view", "costing.edit".
// Roles are named sets of these, so Admin can create and change roles from the Roles page.

export interface ModuleDef {
  key: string;
  label: string;
  view: string;        // what View allows
  edit?: string;       // what Edit allows (absent = view-only module)
}

export const MODULES: ModuleDef[] = [
  { key: 'tenders', label: 'All tenders', view: 'See every tender on the dashboard (otherwise only tenders at their stage or that they are part of)' },
  { key: 'bid_upload', label: '1 · Bid upload', view: 'All bid details, the bid PDF and the bid documents (without it: only bid no, item category and quantity)', edit: 'Upload bids and correct extracted fields' },
  { key: 'tech_review', label: '2 · Tech review', view: 'Tech decisions and the tech spec PDF', edit: 'Decide Yes / No / On hold' },
  { key: 'bid_prep', label: '3 · Bid participation', view: '2IC, CO and pre-bid', edit: 'Fill in 2IC, CO and pre-bid; upload bid documents' },
  { key: 'quotation', label: '4 · Quotation & TEC details', view: 'Quoted price, TEC date and venue', edit: 'Enter quoted price, TEC date and venue' },
  { key: 'costing', label: '5 · Cost price', view: 'Cost price, BOM and margin (Sales should not have this)', edit: 'Enter the cost price and BOM' },
  { key: 'team', label: '6 · TEC team (Tech)', view: 'Project manager and Tech TEC attendees', edit: 'Choose the project manager and who from Tech goes to the TEC' },
  { key: 'tec', label: '7 · TEC', view: 'TEC attendees and TEC documents', edit: 'Choose Sales TEC attendees and upload TEC documents' },
  { key: 'tec_outcome', label: '8 · TEC outcome', view: 'Whether we qualified and which competitors qualified', edit: 'Record the TEC outcome' },
  { key: 'final_prices', label: '9 · Final prices', view: 'Final prices and L1/L2/L3', edit: 'Enter final prices' },
  { key: 'orders', label: '10 · Orders', view: 'Order and delivery date', edit: 'Record the order' },
  // Steps 11–14 and records (rebuild brief, Phase 2). The step modules above are renamed in Phase 3.
  { key: 'supply_orders', label: 'Supply orders', view: 'Supply orders and their stage', edit: 'Enter the supply order (order no., date, days to deliver, location, final BOM)' },
  { key: 'delivery', label: 'Delivery', view: 'Delivery documents and quantities', edit: 'Attach challan, acceptance letter, training sheet; enter delivered quantities' },
  { key: 'atp', label: 'ATP', view: 'Acceptance test details', edit: 'Enter the ATP and attach the drone acceptance certificate' },
  { key: 'payment', label: 'Payment received', view: 'Payment date, amount and bank reference', edit: 'Record the payment received (Accounts)' },
  { key: 'customers', label: 'Customers', view: 'Customer units and their contacts', edit: 'Add and edit customers and contacts' },
  { key: 'competitors', label: 'Competitors', view: 'Competitor list and history', edit: 'Add and edit competitors and their other spellings' },
  { key: 'users', label: 'Users & roles', view: 'See users and roles', edit: 'Add users, change roles, create and edit roles' },
];

/**
 * Which tenders a role can see (set on the Roles page):
 *   "tenders.view"      → All tenders
 *   (neither)           → Their own + any tender at a stage their role can edit
 *   "tenders.own_only"  → Only their own (owner, team, pre-bid or TEC attendee)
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

/** Shorthand used in code: P.costing.edit === 'costing.edit' */
export const P = {
  tenders: { view: 'tenders.view' },
  bidUpload: { view: 'bid_upload.view', edit: 'bid_upload.edit' },
  techReview: { view: 'tech_review.view', edit: 'tech_review.edit' },
  bidPrep: { view: 'bid_prep.view', edit: 'bid_prep.edit' },
  quotation: { view: 'quotation.view', edit: 'quotation.edit' },
  costing: { view: 'costing.view', edit: 'costing.edit' },
  team: { view: 'team.view', edit: 'team.edit' },
  tec: { view: 'tec.view', edit: 'tec.edit' },
  tecOutcome: { view: 'tec_outcome.view', edit: 'tec_outcome.edit' },
  finalPrices: { view: 'final_prices.view', edit: 'final_prices.edit' },
  orders: { view: 'orders.view', edit: 'orders.edit' },
  supplyOrders: { view: 'supply_orders.view', edit: 'supply_orders.edit' },
  delivery: { view: 'delivery.view', edit: 'delivery.edit' },
  atp: { view: 'atp.view', edit: 'atp.edit' },
  payment: { view: 'payment.view', edit: 'payment.edit' },
  customers: { view: 'customers.view', edit: 'customers.edit' },
  competitors: { view: 'competitors.view', edit: 'competitors.edit' },
  users: { view: 'users.view', edit: 'users.edit' },
} as const;

/** Which module's Edit permission acts on a tender at each status. */
export const STATUS_MODULE: Record<string, string> = {
  DRAFT: 'bid_upload',
  PENDING_TECH_REVIEW: 'tech_review',
  ON_HOLD: 'tech_review',
  BID_PREPARATION: 'bid_prep',
  QUOTATION: 'quotation',
  COSTING: 'costing',
  TEAM_ASSIGNMENT: 'team',
  TEC: 'tec',
  TEC_OUTCOME: 'tec_outcome',
  RESULT_AWAITED: 'final_prices',
  WON: 'orders',
};

const both = (...keys: string[]) => keys.flatMap((k) => [`${k}.view`, `${k}.edit`]);
const view = (...keys: string[]) => keys.map((k) => `${k}.view`);

// Default roles created by the seed script. Admin always has everything and can't be edited.
export const DEFAULT_ROLES: Record<string, string[]> = {
  Admin: ALL_PERMISSIONS.filter((k) => k !== VISIBILITY.ownOnly), // sees all tenders
  Sales: [
    VISIBILITY.ownOnly, // only their own tenders
    // No Cost price View: Sales never sees cost price, BOM or margin (audit A4)
    ...view('tech_review', 'team'),
    ...both('bid_upload', 'bid_prep', 'quotation', 'tec', 'tec_outcome', 'final_prices', 'orders'),
    ...both('supply_orders', 'delivery', 'atp', 'customers', 'competitors'),
    ...view('payment'),
  ],
  Tech: [ // no visibility key = their own + any tender waiting at a Tech stage
    // No Bid upload View: Tech sees only bid no, item category, quantity and the tech spec
    ...view('bid_prep', 'quotation', 'tec', 'tec_outcome', 'final_prices', 'orders'),
    ...both('tech_review', 'costing', 'team'),
    ...view('supply_orders', 'delivery'),
    ...both('atp'), // Tech + Sales do the ATP at the client
  ],
  // New (rebuild brief): records the payment received; sees supply orders and payments
  Accounts: [
    VISIBILITY.all,
    ...view('supply_orders', 'delivery', 'atp'),
    ...both('payment'),
  ],
};
