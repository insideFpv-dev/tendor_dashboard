'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Kpi, useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtShort, STATE_LABEL, type TenderRow } from '@/lib/types';

type Filter = 'active' | 'won' | 'closed' | 'all';
const DAY = 86_400_000;

/** Applied bids, steps 5–10: pre-bid, TEC team, competitors, TEC result, final bidding. */
export default function Evaluation() {
  const { can } = useAuth();
  const router = useRouter();
  const { data, error } = useLoad<TenderRow[]>('/tenders');
  const [filter, setFilter] = useState<Filter>('active');
  const applied = useMemo(() => (data ?? []).filter((t) => t.appliedAt || t.currentStep >= 6), [data]);
  const now = Date.now();
  const active = applied.filter((t) => t.state === 'OPEN');
  const shown = applied
    .filter((t) => filter === 'all' || (filter === 'active' ? t.state === 'OPEN' : filter === 'won' ? t.state === 'WON' : t.state !== 'OPEN' && t.state !== 'WON'))
    .sort((a, b) => (a.tecDateTime ?? a.bidEndDate ?? '9').localeCompare(b.tecDateTime ?? b.bidEndDate ?? '9'));
  const tecSoon = active.filter((t) => t.tecDateTime && new Date(t.tecDateTime).getTime() - now <= 14 * DAY && new Date(t.tecDateTime).getTime() >= now - DAY);
  const finalWeek = active.filter((t) => t.currentStep === 9 || (t.currentStep >= 6 && t.bidEndDate && new Date(t.bidEndDate).getTime() - now <= 7 * DAY && new Date(t.bidEndDate).getTime() >= now - DAY));
  const ordersToEnter = applied.filter((t) => t.state === 'WON' && t.currentStep === 11);

  return (
    <>
      <div className="ph">
        <div>
          <h1>Evaluation</h1>
          <p>Applied bids: pre-bid, TEC team, competitors, TEC result, final bidding.</p>
        </div>
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <div className="g g4">
        <Kpi label="In evaluation" value={data ? active.length : '…'} />
        <Kpi label="TECs in 14 days" value={tecSoon.length} note={tecSoon[0] ? `${fmtShort(tecSoon[0].tecDateTime, false)} · ${tecSoon[0].tecVenue ?? ''}` : undefined} />
        <Kpi label="Final bidding this week" value={finalWeek.length} tone={finalWeek.length ? 'bad' : undefined} />
        <Kpi label="Supply orders to enter" value={ordersToEnter.length} note="Won, no order yet" tone={ordersToEnter.length ? 'bad' : undefined} />
      </div>

      <div className="card">
        <h2>
          Bids in evaluation
          <span className="chips" role="group" aria-label="Filter">
            {([['active', 'In progress'], ['won', 'Won'], ['closed', 'Lost / closed'], ['all', 'All']] as [Filter, string][]).map(([k, l]) => (
              <button key={k} type="button" className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </span>
        </h2>
        {data && !shown.length ? <div className="empty"><h3>Nothing here</h3><div>Bids appear here once they are applied on GeM.</div></div> : (
          <div className="tw">
            <table>
              <thead><tr><th>Bid</th><th>Customer · item</th><th>Pre-bid</th><th>TEC team</th><th>Competitors</th><th>TEC result</th><th>Final</th><th>Next</th></tr></thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} onClick={() => router.push(`/tenders/${t.id}`)} style={{ cursor: 'pointer' }} className={t.currentStep === 9 && t.state === 'OPEN' ? 'now' : ''}>
                    <td><Link className="t mono" href={`/tenders/${t.id}`}>{t.bidNo}</Link></td>
                    <td><b className="ink">{t.customerName ?? '—'}</b><span className="sub-line">{t.itemCategory} × {t.quantity ?? '—'}</span></td>
                    <td>{prebid(t)}</td>
                    <td>{teamPill(t)}</td>
                    <td>{t.competitorCount ? `${t.competitorCount} entered` : '—'}</td>
                    <td>{t.qualified === true ? <span className="tag good">Qualified</span> : t.qualified === false ? <span className="tag bad">Not qualified</span> : t.tecDateTime ? fmtShort(t.tecDateTime, false) : '—'}</td>
                    <td>{t.state === 'WON' ? <span className="tag good">L1 · Won</span> : t.ourRank ? `L${t.ourRank}` : '—'}</td>
                    <td>{nextTag(t, can('final_prices.view'))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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

function teamPill(t: TenderRow) {
  if (t.currentStep > 6 || t.state !== 'OPEN') return t.tec.pm ? <span className="tag good">Set</span> : '—';
  if (t.currentStep < 6) return '—';
  if (!t.tec.pm) return <span className="tag warn">PM to pick</span>;
  if (!t.tec.sales) return <span className="tag warn">Sales to pick</span>;
  if (!t.tec.tech) return <span className="tag warn">Tech to pick</span>;
  return <span className="tag good">Set</span>;
}

function nextTag(t: TenderRow, prices: boolean) {
  if (t.state === 'WON') return t.currentStep === 11 ? <span className="tag bad">Enter supply order</span> : <span className="tag good">Won</span>;
  if (t.state !== 'OPEN') return <span className="tag">{STATE_LABEL[t.state]}</span>;
  const text = {
    5: 'Pre-bid', 6: 'Pick TEC team', 7: 'Enter competitors', 8: 'Record TEC result', 9: prices ? 'Enter final prices' : 'Final bidding',
  }[t.currentStep] ?? t.next.text;
  return <span className={`tag ${t.next.blocked ? '' : 'warn'}`} title={t.next.blocked ?? undefined}>{text}{t.next.blocked ? ' (locked)' : ''}</span>;
}
