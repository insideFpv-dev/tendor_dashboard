// Every permission in the system. Roles are just named sets of these,
// so Admin can create custom roles later without code changes.
export const PERMISSIONS = {
  TENDER_CREATE: 'tender.create',             // Stage 1: upload bid + tech spec
  TENDER_VIEW_ALL: 'tender.view_all',
  TENDER_VIEW_ASSIGNED: 'tender.view_assigned',
  TENDER_TECH_REVIEW: 'tender.tech_review',   // Stage 2: Yes / No / On hold
  TENDER_BID_PREP: 'tender.bid_prep',         // Stage 3: 2IC, CO, pre-bid
  TENDER_QUOTE: 'tender.quote',               // Stage 4: quoted price, TEC date
  TENDER_COSTING: 'tender.costing',           // Stage 5: BOM + cost price
  TENDER_TEAM: 'tender.team',                 // Stage 6: project manager, team, Tech TEC attendees
  TENDER_RESULT: 'tender.result',             // Stages 7–8: Sales TEC attendees, TEC result, final prices
  TENDER_ORDER: 'tender.order',               // Stage 9: order, delivery date
  COST_VIEW: 'cost.view',                     // see BOM, cost price and margin
  USERS_MANAGE: 'users.manage',
  ROLES_MANAGE: 'roles.manage',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;

// Default roles created by the seed script.
export const DEFAULT_ROLES: Record<string, PermissionKey[]> = {
  Admin: Object.values(P),
  Sales: [
    P.TENDER_CREATE,
    P.TENDER_VIEW_ALL,
    P.TENDER_BID_PREP,
    P.TENDER_QUOTE,
    P.TENDER_RESULT,
    P.TENDER_ORDER,
    P.COST_VIEW, // Sales sees cost + margin after Tech saves it
  ],
  Tech: [
    P.TENDER_VIEW_ASSIGNED,
    P.TENDER_TECH_REVIEW,
    P.TENDER_COSTING,
    P.TENDER_TEAM,
    P.COST_VIEW,
  ],
};
