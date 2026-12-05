import type { TenderStatus } from '@prisma/client';

/** Statuses Tech users can see even before they are on the project team. */
export const TECH_VISIBLE_STATUSES: TenderStatus[] = [
  'PENDING_TECH_REVIEW',
  'ON_HOLD',
  'COSTING',
  'TEAM_ASSIGNMENT',
];

/**
 * Which status each stage action is allowed from, and where it goes.
 * One place to read the whole flow; the service enforces it.
 */
export const STAGE_RULES = {
  updateDraft:  { from: ['DRAFT'] },
  sendToTech:   { from: ['DRAFT'],                           to: 'PENDING_TECH_REVIEW' },
  techDecision: { from: ['PENDING_TECH_REVIEW', 'ON_HOLD'] }, // → BID_PREPARATION | NOT_BIDDING | ON_HOLD
  bidPrep:      { from: ['BID_PREPARATION'],                 to: 'QUOTATION' },
  quotation:    { from: ['QUOTATION'],                       to: 'COSTING' },
  costing:      { from: ['COSTING'],                         to: 'TEAM_ASSIGNMENT' },
  team:         { from: ['TEAM_ASSIGNMENT'],                 to: 'RESULT_AWAITED' },
  result:       { from: ['RESULT_AWAITED'] },                // → WON | LOST | DISQUALIFIED
  order:        { from: ['WON'],                             to: 'ORDER_RECEIVED' },
} as const satisfies Record<string, { from: readonly TenderStatus[]; to?: TenderStatus }>;

export interface RankedBidder {
  bidderName: string;
  isOurCompany: boolean;
  finalPrice: number | null;
  rank: number | null;
}

/**
 * Ranks bidders by final price, lowest first (L1, L2, L3 …).
 * Bidders with equal prices share a rank. Bidders without a price get no rank.
 */
export function rankBidders(
  bidders: { bidderName: string; isOurCompany?: boolean; finalPrice?: number | null }[],
): RankedBidder[] {
  const priced = bidders
    .filter((b) => b.finalPrice != null)
    .sort((a, b) => (a.finalPrice as number) - (b.finalPrice as number));

  const ranked: RankedBidder[] = [];
  let rank = 0;
  let lastPrice: number | null = null;
  priced.forEach((b, i) => {
    if (b.finalPrice !== lastPrice) rank = i + 1;
    lastPrice = b.finalPrice as number;
    ranked.push({ bidderName: b.bidderName, isOurCompany: !!b.isOurCompany, finalPrice: lastPrice, rank });
  });
  bidders
    .filter((b) => b.finalPrice == null)
    .forEach((b) => ranked.push({ bidderName: b.bidderName, isOurCompany: !!b.isOurCompany, finalPrice: null, rank: null }));
  return ranked;
}

/** Won only if our company is L1. A tie at L1 counts as Won here; change if your policy differs. */
export function resultOutcome(qualified: boolean, ranked: RankedBidder[]): TenderStatus {
  if (!qualified) return 'DISQUALIFIED';
  return ranked.some((b) => b.isOurCompany && b.rank === 1) ? 'WON' : 'LOST';
}
