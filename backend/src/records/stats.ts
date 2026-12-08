/**
 * Figures for the Customers and Competitors pages (rebuild brief, Part C 8–9). Pure, so tested.
 */

export interface BidRow { state: string; currentStep: number }

/** Bids, open, won, lost and the win rate (won out of decided). */
export function customerStats(bids: BidRow[]) {
  const won = bids.filter((b) => b.state === 'WON' || b.state === 'WON_MATCHED').length;
  const lost = bids.filter((b) => b.state === 'LOST' || b.state === 'DISQUALIFIED').length;
  return {
    bids: bids.length,
    open: bids.filter((b) => b.state === 'OPEN').length,
    won,
    lost,
    winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
  };
}

/** One tender where we met this competitor: their row and ours. */
export interface Meeting {
  them: { qualified: boolean | null; finalPrice: number | null; rank: number | null };
  us: { qualified: boolean | null; finalPrice: number | null; rank: number | null } | null;
}

/**
 * Bids met, times qualified, times L1, and the average price gap to us, as a % of our price
 * (positive = they were dearer). Only tenders where both prices are known count for the gap.
 */
export function competitorStats(meetings: Meeting[]) {
  const gaps = meetings
    .filter((m) => m.them.finalPrice != null && m.us?.finalPrice)
    .map((m) => ((m.them.finalPrice! - m.us!.finalPrice!) / m.us!.finalPrice!) * 100);
  const decided = meetings.filter((m) => m.them.rank != null && m.us?.rank != null);
  return {
    met: meetings.length,
    qualified: meetings.filter((m) => m.them.qualified === true).length,
    l1: meetings.filter((m) => m.them.rank === 1).length,
    avgGapPct: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null,
    // Head to head, on tenders where both were ranked
    beatUs: decided.filter((m) => m.them.rank! < m.us!.rank!).length,
    weBeat: decided.filter((m) => m.us!.rank! < m.them.rank!).length,
  };
}
