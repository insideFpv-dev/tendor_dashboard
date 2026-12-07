import type { TenderState, TenderStatus } from '@prisma/client';

/**
 * How each status of the old 10-step flow maps onto the 14-step flow (rebuild brief,
 * Part B), as approved on 7 Dec 2026. Pure, so it's unit-tested and used both by the
 * one-time data script and while the old screens are still in use (Phase 3 replaces them).
 */
export const STEP_FOR_STATUS: Record<TenderStatus, { step: number; state: TenderState; note: string }> = {
  DRAFT:               { step: 1,  state: 'OPEN',   note: 'Upload bid' },
  PENDING_TECH_REVIEW: { step: 2,  state: 'OPEN',   note: 'Can we do it?' },
  ON_HOLD:             { step: 2,  state: 'OPEN',   note: 'Can we do it? (on hold)' },
  NOT_BIDDING:         { step: 2,  state: 'NO_BID', note: 'Closed at step 2 with Tech’s reason' },
  BID_PREPARATION:     { step: 3,  state: 'OPEN',   note: 'Cost price (participation details kept)' },
  QUOTATION:           { step: 3,  state: 'OPEN',   note: 'Cost price (cost not entered yet)' },
  COSTING:             { step: 3,  state: 'OPEN',   note: 'Cost price (quoted price kept for step 4)' },
  TEAM_ASSIGNMENT:     { step: 6,  state: 'OPEN',   note: 'TEC team (step 4 counts as done)' },
  TEC:                 { step: 6,  state: 'OPEN',   note: 'TEC team (waiting for Sales attendees)' },
  TEC_OUTCOME:         { step: 7,  state: 'OPEN',   note: 'Competitors at TEC' },
  DISQUALIFIED:        { step: 8,  state: 'LOST',   note: 'Closed at step 8: disqualified at TEC' },
  RESULT_AWAITED:      { step: 9,  state: 'OPEN',   note: 'Final bidding' },
  WON:                 { step: 11, state: 'WON',    note: 'Supply order' },
  LOST:                { step: 10, state: 'LOST',   note: 'Closed at step 10' },
  ORDER_RECEIVED:      { step: 12, state: 'WON',    note: 'Delivery (order becomes a supply order)' },
};

export interface OldTenderFacts {
  status: TenderStatus;
  quotedPrice: unknown;
  disqualifyReason: string | null;
  techDecisions: { decision: string; reason: string | null; createdAt: Date }[];
  bidResults: { bidderName: string; isOurCompany: boolean; rank: number | null; finalPrice: unknown }[];
}

export interface NewStepFields {
  currentStep: number;
  state: TenderState;
  onHold: boolean;
  noBidReason: string | null;
  lostReason: string | null;
  applied: boolean; // step 4 (apply on GeM) counts as done
}

const money = (v: unknown) => (v == null ? '' : ` at ₹${Number(v).toLocaleString('en-IN')}`);

export function mapTender(t: OldTenderFacts): NewStepFields {
  const m = STEP_FOR_STATUS[t.status];
  const latestNo = [...t.techDecisions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).find((d) => d.decision === 'NO');
  const l1 = t.bidResults.find((b) => b.rank === 1 && !b.isOurCompany);
  return {
    currentStep: m.step,
    state: m.state,
    onHold: t.status === 'ON_HOLD',
    noBidReason: t.status === 'NOT_BIDDING' ? latestNo?.reason ?? 'Tech said No' : null,
    lostReason:
      t.status === 'DISQUALIFIED' ? `Disqualified at TEC${t.disqualifyReason ? `: ${t.disqualifyReason}` : ''}`
      : t.status === 'LOST' ? (l1 ? `L1 was ${l1.bidderName}${money(l1.finalPrice)}` : 'Another bidder was L1')
      : null,
    // From the TEC team on, the quote and cost are both in → step 4 (apply on GeM) counts as done
    applied: m.step >= 6,
  };
}

/** "3  NAGA Regt." → "3 naga regt": one key for spellings that differ only in case, spaces or a trailing dot. */
export const nameKey = (s: string) => s.toLowerCase().replace(/[.,]+$/g, '').replace(/\s+/g, ' ').trim();

/** Whole days between two dates (order date → delivery date). */
export const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000);
