'use client';

import Link from 'next/link';
import { Kpi, useLoad } from '@/components/ui';
import { inr, STATE_LABEL, type TenderState } from '@/lib/types';

interface Reports {
  winRate: number | null; won: number; lost: number; open: number; noBid: number;
  byMonth: { month: string; submitted: number; won: number }[];
  funnel: { label: string; count: number }[];
  reasons: { label: string; count: number }[];
  recentReasons: { id: string; bidNo: string; state: TenderState; reason: string | null }[];
  pipeline: number | null; avgMarginPct: number | null; avgDaysToPayment: number | null; paidTotal: number | null; medianReviewDays: number | null;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Win rate, bids by month, pipeline, margins, reasons for losing or passing, time to payment. */
export default function ReportsPage() {
  const { data: r, error } = useLoad<Reports>('/reports');
  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!r) return <div className="muted"><span className="spin" /> Loading reports…</div>;
  const max = Math.max(1, ...r.byMonth.map((m) => Math.max(m.submitted, m.won)));
  const top = Math.max(1, r.funnel[0]?.count ?? 1);
  const reasonMax = Math.max(1, ...r.reasons.map((x) => x.count));

  return (
    <>
      <div className="ph">
        <div>
          <h1>Reports</h1>
          <p>Across the bids you can see. Figures you aren’t allowed to see (cost, margin, payments) are left out.</p>
        </div>
      </div>

      <div className="g g4">
        <Kpi label="Win rate" value={r.winRate == null ? '—' : `${r.winRate}%`} note={`${r.won} won · ${r.lost} lost`} />
        <Kpi label="Pipeline value" value={r.pipeline == null ? '—' : inr(r.pipeline)} note={`Quoted, ${r.open} open bids`} />
        <Kpi label="Average margin on won bids" value={r.avgMarginPct == null ? '—' : `${r.avgMarginPct}%`} note="Final price against cost price" />
        <Kpi label="Completion to payment" value={r.avgDaysToPayment == null ? '—' : `${r.avgDaysToPayment} days`} note={r.paidTotal != null ? `${inr(r.paidTotal)} received` : 'Average'} />
      </div>

      <div className="g g21">
        <div className="card">
          <h2>Bids submitted and won <small>Last 12 months, by month applied / decided</small></h2>
          <div className="bars" role="img" aria-label="Bids submitted and won per month">
            {r.byMonth.map((m) => {
              const [y, mo] = m.month.split('-');
              return (
                <div key={m.month} className="barcol" title={`${MON[Number(mo) - 1]} ${y}: ${m.submitted} submitted, ${m.won} won`}>
                  <div className="barpair">
                    <i className="b1" style={{ height: `${(m.submitted / max) * 100}%` }}>{m.submitted > 0 && <span>{m.submitted}</span>}</i>
                    <i className="b2" style={{ height: `${(m.won / max) * 100}%` }}>{m.won > 0 && <span>{m.won}</span>}</i>
                  </div>
                  <small>{MON[Number(mo) - 1]}</small>
                </div>
              );
            })}
          </div>
          <div className="legend"><span><i className="sw b1" />Submitted (applied on GeM)</span><span><i className="sw b2" />Won</span></div>
        </div>
        <div className="card">
          <h2>From upload to win</h2>
          {r.funnel.map((f) => (
            <div key={f.label} className="hbar">
              <div className="row" style={{ justifyContent: 'space-between' }}><span>{f.label}</span><b>{f.count}</b></div>
              <div className="bar"><i style={{ width: `${(f.count / top) * 100}%` }} /></div>
            </div>
          ))}
          {r.medianReviewDays != null && <p className="hint">Tech takes a median {r.medianReviewDays} days to decide a bid.</p>}
        </div>
      </div>

      <div className="g g2">
        <div className="card">
          <h2>Why we lost or passed</h2>
          {!r.reasons.length && <p className="muted">Nothing lost or passed yet.</p>}
          {r.reasons.map((x) => (
            <div key={x.label} className="hbar">
              <div className="row" style={{ justifyContent: 'space-between' }}><span>{x.label}</span><b>{x.count}</b></div>
              <div className="bar"><i className="bad" style={{ width: `${(x.count / reasonMax) * 100}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="card">
          <h2>Latest reasons</h2>
          <ul className="list">
            {!r.recentReasons.length && <li className="muted">None yet</li>}
            {r.recentReasons.map((x) => (
              <li key={x.id}>
                <div className="grow"><Link href={`/tenders/${x.id}`}><b className="mono">{x.bidNo}</b></Link><span>{x.reason ?? '—'}</span></div>
                <span className="tag">{STATE_LABEL[x.state]}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
