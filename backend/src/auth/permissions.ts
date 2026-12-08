// Access is organised in MODULES: one per step of the 16-step flow (rebuild brief, Part B),
// plus the records (customers, competitors, documents, reports) and admin.
// Each module has "view" and (for most) "edit", e.g. "costing.view", "costing.edit".
// Roles are named sets of these; Admin creates and changes roles on the Roles page.

export interface ModuleDef {
  key: string;
  label: string;
  view: string;        // what View allows
  edit?: string;       // what Edit allows (absent = view-only module)
  group?: 'Bid flow' | 'Orders' | 'Records' | 'Special actions' | 'Admin';
}

export const MODULES: ModuleDef[] = [
  { key: 'tenders', label: 'All tenders', view: 'See every tender (otherwise only tenders at their steps or that they are part of)' },

  { group: 'Bid flow', key: 'bid_upload', label: '1 · Upload bid', view: 'All bid details and the bid PDF (without it: bid no, item, quantity and closing date only)', edit: 'Upload bids and check the details read from the PDF; mark a bid as no-bid or cancelled' },
  { group: 'Bid flow', key: 'tech_review', label: '2 · Feasibility', view: 'Spec checks and Tech’s decision, and the tech spec PDF', edit: 'Check each spec requirement and decide Yes / No / On hold' },
  { group: 'Bid flow', key: 'costing', label: '3 · Cost price · field level 1', view: 'Field level 1: cost price, BOM cost and margin. Without it these are removed from every response, list, export and email', edit: 'Enter the cost per unit for each item and the BOM' },
  { group: 'Bid flow', key: 'apply', label: '4 · Apply on GeM', view: 'Application documents and quoted prices', edit: 'Attach the application documents and enter the quoted price per item' },
  { group: 'Bid flow', key: 'prebid', label: '5 · Pre-bid', view: 'Pre-bid date, place and who attended', edit: 'Record the pre-bid, or that there is none' },
  { group: 'Bid flow', key: 'tec_team', label: '6 · TEC team (Sales)', view: 'TEC date, place, project manager and Sales attendees', edit: 'Set the TEC date and place, pick the project manager and Sales attendees' },
  { group: 'Bid flow', key: 'tec_tech', label: '6 · TEC team (Tech)', view: 'Tech attendees, and the TEC date and place', edit: 'Pick the Tech attendees' },
  { group: 'Bid flow', key: 'tec_competitors', label: '7 · Competitors at TEC', view: 'Who is taking part', edit: 'Enter the competitors taking part, from the Competitors list' },
  { group: 'Bid flow', key: 'tec_outcome', label: '8 · Clarifications and who qualified', view: 'Buyer queries, who qualified at the TEC, representation', edit: 'Answer queries, record who qualified, file a representation' },
  { group: 'Bid flow', key: 'final_prices', label: '9 · Reverse auction and final prices', view: 'RA, final prices, L1/L2/L3, the result (10) and matching offers', edit: 'Enter the RA and final prices; respond to a matching offer' },

  { group: 'Orders', key: 'supply_orders', label: '11 · Supply order', view: 'Supply orders and their stage', edit: 'Enter the supply order (order no., date, days to deliver, location, final BOM)' },
  { group: 'Orders', key: 'epbg', label: '12 · ePBG', view: 'ePBG number, bank, amount and validity', edit: 'Record the ePBG' },
  { group: 'Orders', key: 'delivery', label: '13 · Delivery', view: 'Consignments, delivery documents and quantities', edit: 'Record lots and challans, acceptance letter, training sheet, delivered quantities, extensions and quantity changes' },
  { group: 'Orders', key: 'atp', label: '14 · ATP', view: 'Acceptance test details and performance certificate', edit: 'Enter the ATP, attach the drone acceptance certificate, ask for the performance certificate' },
  { group: 'Orders', key: 'payment', label: '15–16 · CRAC, invoice and payment', view: 'CRAC, invoice, deductions and payment', edit: 'Record the CRAC and invoice, deductions and the payment received' },

  { group: 'Records', key: 'customers', label: 'Customers', view: 'Customer units and their contacts', edit: 'Add and edit customers and contacts' },
  { group: 'Records', key: 'competitors', label: 'Competitors', view: 'Competitor list and history', edit: 'Add and edit competitors and their other spellings' },
  { group: 'Records', key: 'documents', label: 'Documents library', view: 'Every file across the tenders they can see' },
  { group: 'Records', key: 'company_docs', label: 'Company documents', view: 'Udyam/MSE, DPIIT, MII, ISO, OEM and other company papers; attach them to applications', edit: 'Add, replace and remove company documents' },
  { group: 'Records', key: 'employee_docs', label: 'Employee documents (Aadhaar)', view: 'Open and download employee IDs (every view is logged)', edit: 'Add and remove employee IDs' },
  { group: 'Records', key: 'entry_pass', label: 'Entry-pass IDs (send only)', view: 'See whether each TEC/ATP attendee’s ID is on file and email it to the buyer for a gate pass, without opening it' },
  { group: 'Records', key: 'reports', label: 'Reports', view: 'Win rate, pipeline, margins and other reports' },

  // Special actions (brief v2, Part D): separate switches per role
  { group: 'Special actions', key: 'workflow_strip', label: 'See the 16-step workflow strip', view: 'The workflow strip on the bid page (default: Admin, Sales Manager, Sales)' },
  { group: 'Special actions', key: 'act_owner', label: 'Change owner, add or remove team members', view: 'On bids they can edit' },
  { group: 'Special actions', key: 'act_cancel', label: 'Mark No-bid or Cancelled by buyer', view: 'Close a bid early' },
  { group: 'Special actions', key: 'act_matching', label: 'Accept or decline a matching offer', view: 'Answer the buyer’s matching offer after final prices' },
  { group: 'Special actions', key: 'act_bulk', label: 'Bulk change owner', view: 'Select bids on the Bids list and give them a new owner in one step' },
  { group: 'Special actions', key: 'act_export', label: 'Export to Excel', view: 'Export lists and reports' },
  { group: 'Special actions', key: 'act_correct', label: 'Correct a finished step', view: 'Change a finished step, with a reason (logged)' },
  { group: 'Special actions', key: 'act_download', label: 'Download files', view: 'Save PDFs and other files to the computer (without it, files can only be previewed)' },
  { group: 'Special actions', key: 'act_import', label: 'Import past bids', view: 'Import past bids from Excel, and undo an import within 7 days' },
  { group: 'Special actions', key: 'tech_assign', label: 'Assign Tech desk items', view: 'Give Tech desk items to an engineer (Tech Manager)' },

  { group: 'Admin', key: 'users', label: 'Users & roles', view: 'See users and roles', edit: 'Add users, change roles, create and edit roles' },
  { group: 'Admin', key: 'settings', label: 'Settings, reminders, integrations', view: 'See the settings page', edit: 'Change settings, integrations and the transit table' },
  { group: 'Admin', key: 'activity_log', label: 'Activity and permission log', view: 'Who changed which role or user, with before and after' },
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
  /** Only Tech desk items assigned to them (plus anything they are part of) */
  assigned: 'tenders.assigned',
} as const;

/** Every permission key, e.g. ["tenders.view", "bid_upload.view", "bid_upload.edit", …, "tenders.own_only"] */
export const ALL_PERMISSIONS: string[] = [
  ...MODULES.flatMap((m) => (m.edit ? [`${m.key}.view`, `${m.key}.edit`] : [`${m.key}.view`])),
  VISIBILITY.ownOnly,
  VISIBILITY.assigned,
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
  epbg: vm('epbg'),
  delivery: vm('delivery'),
  atp: vm('atp'),
  payment: vm('payment'),
  customers: vm('customers'),
  competitors: vm('competitors'),
  documents: { view: 'documents.view' },
  companyDocs: vm('company_docs'),
  employeeDocs: vm('employee_docs'),
  entryPass: { view: 'entry_pass.view' },
  reports: { view: 'reports.view' },
  users: vm('users'),
  activityLog: { view: 'activity_log.view' },
  settings: vm('settings'),
  workflowStrip: { view: 'workflow_strip.view' },
  actOwner: { view: 'act_owner.view' },
  actCancel: { view: 'act_cancel.view' },
  actMatching: { view: 'act_matching.view' },
  actBulk: { view: 'act_bulk.view' },
  actExport: { view: 'act_export.view' },
  actCorrect: { view: 'act_correct.view' },
  techAssign: { view: 'tech_assign.view' },
  actImport: { view: 'act_import.view' },
  actDownload: { view: 'act_download.view' },
} as const;

/** Which modules' Edit acts on a tender at each step (1–16). Step 10 (result) is automatic. */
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
  12: ['epbg'],
  13: ['delivery'],
  14: ['atp'],
  15: ['payment'],
  16: ['payment'],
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
  Admin: ALL_PERMISSIONS.filter((k) => k !== VISIBILITY.ownOnly && k !== VISIBILITY.assigned), // everything, all records
  // Leadership: sees every bid, order, price and report; edits nothing
  Management: [
    VISIBILITY.all,
    ...view('bid_upload', 'tech_review', 'costing', 'apply', 'prebid', 'tec_team', 'tec_tech', 'tec_competitors', 'tec_outcome', 'final_prices',
      'supply_orders', 'epbg', 'delivery', 'atp', 'payment', 'customers', 'competitors', 'documents', 'company_docs', 'reports', 'activity_log', 'act_download'),
  ],
  // Head of sales: edits every bid and order, sees margin, reassigns bids
  'Sales Manager': [
    VISIBILITY.all,
    ...both('bid_upload', 'apply', 'prebid', 'tec_team', 'tec_competitors', 'tec_outcome', 'final_prices', 'supply_orders', 'delivery', 'atp',
      'customers', 'competitors', 'company_docs'),
    ...view('tech_review', 'costing', 'tec_tech', 'epbg', 'payment', 'documents', 'reports', 'entry_pass',
      'workflow_strip', 'act_owner', 'act_cancel', 'act_matching', 'act_bulk', 'act_export', 'act_download'),
  ],
  // Sales: steps 1, 4, 5, 6 (PM + Sales attendees), 7, 8, 9, 11, 13; only bids they own or co-work on.
  // Never sees cost price, BOM cost or margin.
  Sales: [
    VISIBILITY.ownOnly,
    ...both('bid_upload', 'apply', 'prebid', 'tec_team', 'tec_competitors', 'tec_outcome', 'final_prices',
      'supply_orders', 'delivery', 'atp', 'customers', 'competitors'),
    ...view('tech_review', 'tec_tech', 'epbg', 'payment', 'documents', 'reports', 'company_docs', 'entry_pass',
      'workflow_strip', 'act_owner', 'act_cancel', 'act_export', 'act_download'),
  ],
  // Head of R&D: all feasibility, cost price, TEC and ATP tech work; assigns Tech desk items
  'Tech Manager': [
    ...both('tech_review', 'costing', 'tec_tech', 'tec_outcome', 'atp'),
    ...view('bid_upload', 'supply_orders', 'delivery', 'documents', 'company_docs', 'reports', 'tech_assign'),
  ],
  // Tech: steps 2, 3, 6 (Tech attendees only), 14. Sees only the tech spec plus bid no., item,
  // quantity and closing date/time (and the TEC date and place, to attend it).
  Tech: [
    ...both('tech_review', 'costing', 'tec_tech', 'atp'),
  ],
  // Finance: ePBG, CRAC and invoice, deductions, payment; reads prices and margin
  Accounts: [
    VISIBILITY.all,
    ...view('bid_upload', 'costing', 'final_prices', 'supply_orders', 'delivery', 'customers', 'documents', 'reports', 'act_download'),
    ...both('epbg', 'payment', 'company_docs'),
  ],
  // HR (brief v2): employee documents and user records; nothing in the bid flow
  HR: [
    ...both('employee_docs', 'users'),
    ...view('entry_pass', 'act_download'),
  ],
  // Production: reads supply orders and deliverables; edits dispatch and consignments
  Production: [
    VISIBILITY.all,
    ...view('supply_orders', 'documents'),
    ...both('delivery'),
  ],
  // Auditor: read only, time-limited (set "Access until" on the user)
  Auditor: [
    VISIBILITY.all,
    ...view('bid_upload', 'apply', 'prebid', 'tec_team', 'tec_competitors', 'tec_outcome', 'final_prices', 'supply_orders', 'epbg',
      'delivery', 'atp', 'payment', 'customers', 'competitors', 'documents', 'company_docs', 'reports', 'activity_log'),
  ],
};
