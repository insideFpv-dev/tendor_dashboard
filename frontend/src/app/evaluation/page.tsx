'use client';

import { useMemo } from 'react';
import { ListHead, ListView, Who } from '@/components/ListView';
import { useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtShort, isWon, STATE_LABEL, STEP_TITLES, type TenderRow } from '@/lib/types';

const DAY = 86_400_000;

/** Where an applied bid stands, as one coloured label (brief v2 mockup 03). */
function stage(t: TenderRow): [string, string] {
  if (isWon(t.state)) return t.hasOrder ? ['Won', 'st-green'] : ['Won · no order', 'st-red'];
  if (t.state === 'LOST') return ['Lost', 'st-grey'];
  if (t.state === 'DISQUALIFIED') return ['Disqualified', 'st-grey'];
  if (t.state === 'CANCELLED') return ['Cancelled by buyer', 'st-grey'];
  if (t.state === 'NO_BID') return ['No-bid', 'st-grey'];
  if (t.representationPending) return ['Representation', 'st-orange'];
  if (t.matchingPending) return ['Matching offer', 'st-purple'];
  if (t.openQueries) return ['Clarification due', 'st-red'];
  return ({ 4: ['Applied', 'st-grey'], 5: ['Pre-bid', 'st-orange'], 6: ['TEC team', 'st-orange'], 7: ['Competitors', 'st-blue'], 8: ['TEC result', 'st-blue'], 9: ['Reverse auction', 'st-purple'], 10: ['Result', 'st-purple'] } as Record<number, [string, string]>)[t.currentStep] ?? ['In progress', 'st-grey'];
}
const LOSS: Record<string, string> = { PRICE: 'Priced Above L1', DISQUALIFIED: 'Disqualified at TEC', DECLINED_MATCHING: 'Declined Matching Offer' };

/** Applied bids, steps 5–10, as an ERP list view. */
export default function Evaluation() {
  const { can } = useAuth();
  const { data, error } = useLoad<TenderRow[]>('/tenders');
  const applied = useMemo(() => data && data.filter((t) => t.appliedAt || t.currentStep >= 5), [data]);
  const now = Date.now();
  const open = (t: TenderRow) => t.state === 'OPEN';
  const losses = [...new Set((applied ?? []).map((t) => t.lossCategory).filter((x): x is string => !!x))];

  return (
    <>
      <ListHead title="Evaluation" sub="Applied bids: pre-bid, TEC, clarifications, final bidding, result" />
      {error && <div className="alert bad" role="alert">{error}</div>}

      <ListView<TenderRow>
        rows={applied}
        rowKey={(t) => t.id}
        href={(t) => `/tenders/${t.id}`}
        sections={[
          {
            title: 'Stage',
            items: [
              { key: 'all', label: 'All', match: () => true },
              { key: 'open', label: 'In Progress', match: open },
              { key: 'tec', label: 'Pre-bid / TEC Team', match: (t) => open(t) && (t.currentStep === 5 || t.currentStep === 6) },
              { key: 'comp', label: 'Competitors', match: (t) => open(t) && t.currentStep === 7 },
              { key: 'q', label: 'Clarification Due', match: (t) => open(t) && !!t.openQueries },
              { key: 'ra', label: 'Reverse Auction', match: (t) => open(t) && t.currentStep === 9 },
              { key: 'rep', label: 'Representation', match: (t) => open(t) && !!t.representationPending },
              { key: 'mo', label: 'Matching Offer', match: (t) => open(t) && !!t.matchingPending },
              { key: 'won', label: 'Won', match: (t) => isWon(t.state) },
              { key: 'noorder', label: 'Won · No Order', match: (t) => isWon(t.state) && !t.hasOrder },
              { key: 'lost', label: 'Lost', match: (t) => t.state === 'LOST' || t.state === 'DISQUALIFIED' },
              { key: 'cancel', label: 'Cancelled by Buyer', match: (t) => t.state === 'CANCELLED' },
            ],
          },
          ...(losses.length ? [{ title: 'Lost · Reason', items: losses.map((l) => ({ key: l, label: LOSS[l] ?? l, match: (t: TenderRow) => t.lossCategory === l })) }] : []),
          {
            title: 'TEC',
            items: [{ key: '14', label: 'Next 14 Days', match: (t) => !!t.tecDateTime && new Date(t.tecDateTime).getTime() >= now - DAY && new Date(t.tecDateTime).getTime() - now <= 14 * DAY }],
          },
        ]}
        filters={[
          { key: 'bid', label: 'Bid No', kind: 'text', value: (t) => [t.bidNo] },
          { key: 'cust', label: 'Customer', kind: 'text', value: (t) => [t.customerName, t.itemCategory] },
          { key: 'stage', label: 'Stage', kind: 'select', options: [5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: STEP_TITLES[n]! })), match: (t, v) => open(t) && t.currentStep === Number(v) },
        ]}
        sort={{ label: 'TEC date', value: (t) => t.tecDateTime ?? t.bidEndDate }}
        columns={[
          { key: 'cust', label: 'Customer', title: true, render: (t) => t.customerName ?? t.itemCategory ?? '—' },
          { key: 'stage', label: 'Stage', render: (t) => { const [l, c] = stage(t); return <span className={`st ${c}`}>{l}</span>; } },
          { key: 'bid', label: 'Bid No', render: (t) => <span className="mono">{t.bidNo}</span> },
          { key: 'pre', label: 'Pre-bid', render: prebid },
          { key: 'tec', label: 'TEC', render: (t) => (t.qualified === false ? 'Disqualified' : t.currentStep > 8 || t.qualified === true ? 'Done' : t.tecDateTime ? fmtShort(t.tecDateTime, false) : '—') },
          { key: 'close', label: 'Bid Closes', render: (t) => (t.bidEndDate && new Date(t.bidEndDate).getTime() < now ? 'Closed' : fmtShort(t.bidEndDate)) },
          { key: 'comp', label: 'Comp.', num: true, render: (t) => t.competitorCount || '—' },
          { key: 'rank', label: 'Rank', num: true, render: (t) => (t.ourRank ? `L${t.ourRank}` : '—') },
          { key: 'next', label: 'Next', render: (t) => nextTag(t, can('final_prices.view')) },
          { key: 'who', label: 'Assigned', render: (t) => <Who name={t.owner?.name} /> },
        ]}
        empty={<><h3>Nothing here</h3><div>Bids appear here once they are applied on GeM.</div></>}
      />
    </>
  );
}

function prebid(t: TenderRow) {
  if (t.prebidHeld === false) return 'None';
  if (t.prebidAttending === true) return `${fmtShort(t.prebidDateTime, false)} · attended`;
  if (t.prebidAttending === false) return 'Not attended';
  return t.prebidDateTime ? fmtShort(t.prebidDateTime, false) : '—';
}

function nextTag(t: TenderRow, prices: boolean) {
  if (isWon(t.state)) return !t.hasOrder ? <span className="tag bad">Enter supply order</span> : <span className="tag good">Order entered</span>;
  if (t.state !== 'OPEN') return <span className="tag">{STATE_LABEL[t.state]}</span>;
  const text = {
    5: 'Pre-bid', 6: 'Pick TEC team', 7: 'Enter competitors', 8: 'Record TEC result', 9: prices ? 'RA and final prices' : 'Final bidding', 10: 'Matching offer',
  }[t.currentStep] ?? t.next.text;
  return <span className={`tag ${t.next.blocked ? '' : 'warn'}`} title={t.next.blocked ?? undefined}>{text}{t.next.blocked ? ' (locked)' : ''}</span>;
}
