'use client';

import { useMemo } from 'react';
import { ListHead, ListView } from '@/components/ListView';
import { useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtShort, isWon, STATE_LABEL, STEP_TITLES, type TenderRow } from '@/lib/types';

const DAY = 86_400_000;

/** Where an applied bid stands, as one coloured label (brief v2 mockup 03). */
function stage(t: TenderRow): [string, string] {
  if (isWon(t.state)) return t.hasOrder ? ['Won', 'st-green'] : ['Won · no SO', 'st-red'];
  if (t.state === 'LOST') return ['Lost', 'st-grey'];
  if (t.state === 'DISQUALIFIED') return ['Disqualified', 'st-grey'];
  if (t.state === 'CANCELLED') return ['Cancelled', 'st-grey'];
  if (t.state === 'NO_BID') return ['No-bid', 'st-grey'];
  if (t.representationPending) return ['Represent.', 'st-orange'];
  if (t.matchingPending) return ['Matching', 'st-purple'];
  if (t.openQueries) return ['Query due', 'st-red'];
  return ({ 4: ['Applied', 'st-grey'], 5: ['Pre-bid', 'st-orange'], 6: ['TEC team', 'st-orange'], 7: ['Competitors', 'st-blue'], 8: ['TEC result', 'st-blue'], 9: ['RA', 'st-purple'], 10: ['Result', 'st-purple'] } as Record<number, [string, string]>)[t.currentStep] ?? ['In progress', 'st-grey'];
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

      <div className="ev-list">
      <ListView<TenderRow>
        scrollX
        rows={applied}
        rowKey={(t) => t.id}
        href={(t) => `/tenders/${t.id}`}
        cards={[
          { key: 'tec14', label: 'TEC in Next 14 Days', match: (t) => open(t) && !!t.tecDateTime && new Date(t.tecDateTime).getTime() >= now - DAY && new Date(t.tecDateTime).getTime() - now <= 14 * DAY, note: 'Teams and entry passes' },
          { key: 'q', label: 'Clarification Due', match: (t) => open(t) && !!t.openQueries, tone: 'bad', note: 'Reply before the due time' },
          { key: 'ra', label: 'Reverse Auction', match: (t) => open(t) && t.currentStep === 9, note: 'RA and final prices' },
          { key: 'offer', label: 'Offer or Representation', match: (t) => open(t) && (!!t.matchingPending || !!t.representationPending), tone: 'warn', note: 'Answer the buyer' },
          { key: 'noorder', label: 'Won · No Order Yet', match: (t) => isWon(t.state) && !t.hasOrder, tone: 'warn', note: 'Enter the supply order' },
        ]}
        filters={[
          { key: 'bid', label: 'Bid No', kind: 'text', value: (t) => [t.bidNo] },
          { key: 'cust', label: 'Customer', kind: 'text', value: (t) => [t.customerName, t.itemCategory] },
          { key: 'stage', label: 'Stage', kind: 'select', options: [5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: STEP_TITLES[n]! })), match: (t, v) => open(t) && t.currentStep === Number(v) },
          { key: 'result', label: 'Result', kind: 'select', options: [
            { value: 'open', label: 'In progress' }, { value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }, { value: 'cancel', label: 'Cancelled by buyer' },
          ], match: (t, v) => (v === 'open' ? open(t) : v === 'won' ? isWon(t.state) : v === 'lost' ? t.state === 'LOST' || t.state === 'DISQUALIFIED' : t.state === 'CANCELLED') },
          ...(losses.length ? [{ key: 'reason', label: 'Lost · Reason', kind: 'select' as const, options: losses.map((l) => ({ value: l, label: LOSS[l] ?? l })), match: (t: TenderRow, v: string) => t.lossCategory === v }] : []),
        ]}
        sort={{ label: 'TEC date', value: (t) => t.tecDateTime ?? t.bidEndDate }}
        columns={[
          { key: 'cust', label: 'Customer', title: true, render: (t) => t.customerName ?? t.itemCategory ?? '—' },
          { key: 'stage', label: 'Stage', render: (t) => { const [l, c] = stage(t); return <span className={`st ${c}`}>{l}</span>; } },
          { key: 'bid', label: 'Bid No', render: (t) => <span className="mono">{t.bidNo}</span> },
          { key: 'pre', label: 'Pre-bid', render: prebid },
          { key: 'tec', label: 'TEC', render: (t) => (t.qualified === false ? 'Disqualified' : t.currentStep > 8 || t.qualified === true ? 'Done' : t.tecDateTime ? fmtShort(t.tecDateTime, false) : '—') },
          { key: 'close', label: 'Bid Closes', render: (t) => (t.bidEndDate && new Date(t.bidEndDate).getTime() < now ? 'Closed' : fmtShort(t.bidEndDate)) },
          { key: 'comp', label: 'Comp.', render: (t) => t.competitorCount || '—' },
          { key: 'rank', label: 'Rank', render: (t) => (t.ourRank ? `L${t.ourRank}` : '—') },
          { key: 'next', label: 'Next', render: (t) => nextTag(t, can('final_prices.view')) },
          { key: 'who', label: 'PM', render: (t) => (t.owner ? <span className="av sm" title={t.owner.name}>{t.owner.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span> : '—') },
        ]}
        empty={<><h3>Nothing here</h3><div>Bids appear here once they are applied on GeM.</div></>}
      />
      </div>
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
  if (isWon(t.state)) return !t.hasOrder ? <span className="tag bad">Enter SO</span> : <span className="tag good">SO entered</span>;
  if (t.state !== 'OPEN') return <span className="tag">{STATE_LABEL[t.state]}</span>;
  const text = {
    5: 'Pre-bid', 6: 'TEC team', 7: 'Competitors', 8: 'TEC result', 9: prices ? 'RA & prices' : 'Final bidding', 10: 'Matching offer',
  }[t.currentStep] ?? t.next.text;
  return <span className={`tag ${t.next.blocked ? '' : 'warn'}`} title={t.next.blocked ?? undefined}>{text}{t.next.blocked ? ' · locked' : ''}</span>;
}
