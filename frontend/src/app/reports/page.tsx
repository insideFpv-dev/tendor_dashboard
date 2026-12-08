'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ListHead } from '@/components/ListView';
import { Kpi, useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { inr, STATE_LABEL, type TenderState } from '@/lib/types';

interface Reports {
  winRate: number | null; won: number; lost: number; open: number; noBid: number;
  byMonth: { month: string; submitted: number; won: number }[];
  funnel: { label: string; count: number }[];
  reasons: { label: string; count: number }[];
  recentReasons: { id: string; bidNo: string; state: TenderState; reason: string | null }[];
  pipeline: number | null; avgMarginPct: number | null; avgDaysToPayment: number | null; paidTotal: number | null; medianReviewDays: number | null;
  submitted?: number; orgs?: string[]; items?: string[];
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Win rate, bids by month, pipeline, margins, reasons for losing or passing, time to payment. */
export default function ReportsPage() {
  const { can } = useAuth();
  const [f, setF] = useState({ months: '12', org: '', item: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data: r, error } = useLoad<Reports>(`/reports${qs ? `?${qs}` : ''}`);
  const head = (
    <>
      <ListHead title="Reports" sub="Tender dashboard">
        {r && can('act_export.view') && <button type="button" className="btn" onClick={() => exportCsv(r)}>Export</button>}
      </ListHead>
      <div className="rp-filters">
        <select aria-label="Period" value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })}>
          <option value="3">Last 3 months</option><option value="6">Last 6 months</option><option value="12">Last 12 months</option><option value="">All time</option>
        </select>
        <select aria-label="Organisation" value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })}>
          <option value="">Organisation</option>{(r?.orgs ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <select aria-label="Item category" value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })}>
          <option value="">Item category</option>{(r?.items ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    </>
  );
  if (error) return <>{head}<div className="alert bad" role="alert">{error}</div></>;
  if (!r) return <>{head}<div className="muted"><span className="spin" /> Loading reports…</div></>;
  const max = Math.max(1, ...r.byMonth.map((m) => Math.max(m.submitted, m.won)));
  const top = Math.max(1, r.funnel[0]?.count ?? 1);
  const reasonMax = Math.max(1, ...r.reasons.map((x) => x.count));

  return (
    <>
      {head}
      <div className="g g4">
        <Kpi label="Win Rate" value={r.winRate == null ? '—' : `${r.winRate}%`} note={`${r.won} won · ${r.lost} lost · cancelled bids excluded`} />
        <Kpi label="Bids Submitted" value={r.submitted ?? '—'} note={f.months ? `Last ${f.months} months` : 'All time'} />
        <Kpi label="Pipeline Value" value={r.pipeline == null ? '—' : inr(r.pipeline)} note={`In evaluation · ${r.open} open bids`} />
        <Kpi label="Days Completion → Payment" value={r.avgDaysToPayment == null ? '—' : r.avgDaysToPayment} note={r.paidTotal != null ? `Average · ${inr(r.paidTotal)} received` : 'Average'} />
      </div>
      {r.avgMarginPct != null && <p className="hint" style={{ marginTop: -6 }}>Average margin on won bids: {r.avgMarginPct}% (final price against cost price).</p>}

      <div className="g g21">
        <div className="card">
          <h2>Submitted vs Won by Month <small>Last 12 months</small></h2>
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
          <h2>From Upload to Win</h2>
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
          <h2>Why We Lose or Pass</h2>
          {!r.reasons.length && <p className="muted">Nothing lost or passed yet.</p>}
          {r.reasons.map((x) => (
            <div key={x.label} className="hbar">
              <div className="row" style={{ justifyContent: 'space-between' }}><span>{x.label}</span><b>{x.count}</b></div>
              <div className="bar"><i className="bad" style={{ width: `${(x.count / reasonMax) * 100}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="card">
          <h2>Latest Reasons</h2>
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

/** The figures on screen as a CSV file (opens in Excel). */
function exportCsv(r: Reports) {
  const rows: (string | number)[][] = [
    ['Win rate %', r.winRate ?? ''], ['Won', r.won], ['Lost', r.lost], ['Open', r.open], ['No-bid', r.noBid], ['Bids submitted', r.submitted ?? ''],
    ['Pipeline value', r.pipeline ?? ''], ['Average margin %', r.avgMarginPct ?? ''], ['Days completion to payment', r.avgDaysToPayment ?? ''], [],
    ['Month', 'Submitted', 'Won'], ...r.byMonth.map((m) => [m.month, m.submitted, m.won]), [],
    ['Reason', 'Count'], ...r.reasons.map((x) => [x.label, x.count]),
  ];
  const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `tender-report-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
