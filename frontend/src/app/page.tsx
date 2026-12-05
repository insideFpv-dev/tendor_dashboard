'use client';

import { IconAlarm, IconFileText, IconInbox, IconPlus, IconSearch, IconTool, IconTrophy } from '@tabler/icons-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  CLOSED, daysUntil, fmtDate, NEXT_OWNER, STATUS_BADGE, STATUS_LABEL, STATUS_TABS,
  WAITING_ON_TECH, type TenderRow, type TenderStatus,
} from '@/lib/types';

export default function Dashboard() {
  const { user, can } = useAuth();
  const fullBid = can('bid_upload.view'); // without it: bid no, item category and quantity only
  const [rows, setRows] = useState<TenderRow[] | null>(null);
  const [status, setStatus] = useState<TenderStatus | 'ALL'>('ALL');
  const [query, setQuery] = useState('');

  useEffect(() => {
    api<TenderRow[]>('/tenders').then(setRows).catch(() => setRows([]));
  }, []);

  const all = useMemo(() => rows ?? [], [rows]);
  const active = all.filter((t) => !CLOSED.includes(t.status));
  const closingSoon = active.filter((t) => {
    const d = daysUntil(t.bidEndDate);
    return d != null && d >= 0 && d <= 7;
  }).length;

  const kpis = [
    { label: 'Active tenders', value: active.length, note: `${all.length} in total`, icon: <IconFileText className="i" stroke={1.8} /> },
    { label: 'Waiting on Tech', value: all.filter((t) => WAITING_ON_TECH.includes(t.status)).length, note: 'Review, cost price or team', icon: <IconTool className="i" stroke={1.8} /> },
    { label: 'Bids closing in 7 days', value: closingSoon, note: `${all.filter((t) => t.status === 'ON_HOLD').length} on hold`, icon: <IconAlarm className="i" stroke={1.8} /> },
    { label: 'Won', value: all.filter((t) => t.status === 'WON' || t.status === 'ORDER_RECEIVED').length, note: `${all.filter((t) => t.status === 'ORDER_RECEIVED').length} with order received`, icon: <IconTrophy className="i" stroke={1.8} /> },
  ];

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    all.forEach((t) => (c[t.status] = (c[t.status] ?? 0) + 1));
    return c;
  }, [all]);
  // only show chips for statuses that have tenders (plus the one selected)
  const chips = STATUS_TABS.filter((s) => counts[s] || s === status);

  const q = query.trim().toLowerCase();
  const shown = all
    .filter((t) => status === 'ALL' || t.status === status)
    .filter((t) => !q || [t.bidNo, t.customerName, t.itemCategory].some((v) => v?.toLowerCase().includes(q)));

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <div className="ph">
        <div>
          <h1>{user ? `${greeting}, ${user.name.split(' ')[0]}` : 'Tenders'}</h1>
          <p>Every tender from bid upload to order{user ? `. Signed in as ${user.role}.` : '.'}</p>
        </div>
        {can('bid_upload.edit') && (
          <div className="row">
            <Link className="btn pri" href="/tenders/new"><IconPlus className="i" stroke={2} /> New tender</Link>
          </div>
        )}
      </div>

      <div className="g g4">
        {kpis.map((k) => (
          <div key={k.label} className="card kpi">
            <div className="l"><span className="ic">{k.icon}</span>{k.label}</div>
            <div className="v">{rows ? k.value : '…'}</div>
            <div className="d" style={{ color: 'var(--muted)', fontWeight: 500 }}>{k.note}</div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>All tenders <small>{rows ? `${shown.length} shown` : 'Loading…'}</small></h2>
        <div className="toolbar">
          <label className="inp">
            <IconSearch className="i" stroke={1.8} />
            <span className="sr">Search tenders</span>
            <input type="search" placeholder={fullBid ? "Search bid no, customer, item" : "Search bid no, item"} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="chips" role="group" aria-label="Filter by status">
            <button type="button" className="chip" aria-pressed={status === 'ALL'} onClick={() => setStatus('ALL')}>
              All<b>{all.length}</b>
            </button>
            {chips.map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}>
                {STATUS_LABEL[s]}<b>{counts[s] ?? 0}</b>
              </button>
            ))}
          </div>
        </div>

        {rows && shown.length === 0 ? (
          <div className="empty">
            <IconInbox size={44} stroke={1.5} />
            <h3>{all.length === 0 ? 'No tenders yet' : 'No tenders match'}</h3>
            <div>
              {all.length === 0
                ? 'Upload a bid document and tech specification to start the first tender.'
                : 'Try another status or search.'}
            </div>
            {all.length === 0 && can('bid_upload.edit') && (
              <Link className="btn pri" href="/tenders/new"><IconPlus className="i" stroke={2} /> New tender</Link>
            )}
          </div>
        ) : (
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Bid No</th>{fullBid && <th>Customer</th>}<th>Item category</th><th className="num">Qty</th>
                  {fullBid && <th>Bid end date</th>}<th>Status</th><th>Owner</th><th>Next action</th>
                </tr>
              </thead>
              <tbody>
                {!rows && <tr><td colSpan={fullBid ? 8 : 6} style={{ color: 'var(--muted)' }}>Loading tenders…</td></tr>}
                {shown.map((t) => {
                  const d = daysUntil(t.bidEndDate);
                  const open = !CLOSED.includes(t.status);
                  const urgent = open && d != null && d >= 0 && d <= 3;
                  return (
                    <tr key={t.id}>
                      <td><Link className="t mono" href={`/tenders/${t.id}`}>{t.bidNo}</Link></td>
                      {fullBid && <td className="t">{t.customerName ?? '—'}</td>}
                      <td>{t.itemCategory ?? '—'}</td>
                      <td className="num">{t.quantity ?? '—'}</td>
                      {fullBid && <td>
                        {fmtDate(t.bidEndDate)}
                        {open && d != null && (
                          <span className={urgent ? 'down' : ''} style={{ display: 'block', fontSize: 12, color: urgent ? undefined : 'var(--muted)', fontWeight: urgent ? 600 : 400 }}>
                            {d < 0 ? 'Closed' : d === 0 ? 'Closes today' : `${d} day${d === 1 ? '' : 's'} left`}
                          </span>
                        )}
                      </td>}
                      <td><span className={STATUS_BADGE[t.status]}>{STATUS_LABEL[t.status]}</span></td>
                      <td>{t.owner?.name ?? '—'}</td>
                      <td style={{ color: 'var(--muted)' }}>{NEXT_OWNER[t.status]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
