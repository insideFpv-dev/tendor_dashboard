'use client';

import {
  IconAlarm, IconFileText, IconFilePlus, IconInbox, IconSearch, IconTool, IconTrophy,
} from '@tabler/icons-react';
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
  const [rows, setRows] = useState<TenderRow[] | null>(null);
  const [status, setStatus] = useState<TenderStatus | 'ALL'>('ALL');
  const [query, setQuery] = useState('');

  useEffect(() => {
    api<TenderRow[]>('/tenders').then(setRows).catch(() => setRows([]));
  }, []);

  const all = rows ?? [];
  const active = all.filter((t) => !CLOSED.includes(t.status));
  const stats = [
    { label: 'Active tenders', value: active.length, note: `${all.length} in total`, icon: <IconFileText />, color: 'bg-primary text-primary-fg' },
    { label: 'Waiting on Tech', value: all.filter((t) => WAITING_ON_TECH.includes(t.status)).length, note: 'review, costing or team', icon: <IconTool />, color: 'bg-orange text-orange-fg' },
    {
      label: 'Bids closing in 7 days',
      value: active.filter((t) => { const d = daysUntil(t.bidEndDate); return d != null && d >= 0 && d <= 7; }).length,
      note: `${all.filter((t) => t.status === 'ON_HOLD').length} on hold`,
      icon: <IconAlarm />, color: 'bg-dark text-white',
    },
    { label: 'Won', value: all.filter((t) => t.status === 'WON' || t.status === 'ORDER_RECEIVED').length, note: `${all.filter((t) => t.status === 'ORDER_RECEIVED').length} with order received`, icon: <IconTrophy />, color: 'bg-green text-green-fg' },
  ];

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    all.forEach((t) => (c[t.status] = (c[t.status] ?? 0) + 1));
    return c;
  }, [all]);

  const q = query.trim().toLowerCase();
  const shown = all
    .filter((t) => status === 'ALL' || t.status === status)
    .filter((t) => !q || [t.bidNo, t.customerName, t.itemCategory].some((v) => v?.toLowerCase().includes(q)));

  return (
    <>
      <div className="page-header d-print-none">
        <div className="container-xl">
          <div className="row g-2 align-items-center">
            <div className="col">
              <div className="page-pretitle">Overview</div>
              <h2 className="page-title">Tenders</h2>
              {user && <div className="text-secondary mt-1">Signed in as {user.role}</div>}
            </div>
            {can('tender.create') && (
              <div className="col-auto ms-auto">
                <Link href="/tenders/new" className="btn btn-primary">
                  <IconFilePlus size={20} className="me-2" /> New tender
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="page-body">
        <div className="container-xl">
          <div className="row row-deck row-cards">
            {stats.map((s) => (
              <div key={s.label} className="col-sm-6 col-lg-3">
                <div className="card card-sm">
                  <div className="card-body">
                    <div className="row align-items-center">
                      <div className="col-auto">
                        <span className={`avatar ${s.color}`}>{s.icon}</span>
                      </div>
                      <div className="col">
                        <div className="font-weight-medium">{s.label}</div>
                        <div className="h1 mb-0">{rows ? s.value : '…'}</div>
                        <div className="text-secondary small">{s.note}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}

            <div className="col-12">
              <div className="card">
                <div className="card-header flex-wrap gap-2">
                  <h3 className="card-title">All tenders</h3>
                  <div className="card-actions d-flex flex-wrap gap-2 ms-auto">
                    <div className="input-icon">
                      <span className="input-icon-addon"><IconSearch size={18} /></span>
                      <input
                        type="search"
                        className="form-control"
                        placeholder="Search bid no, customer, item"
                        aria-label="Search tenders"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </div>
                    <select
                      className="form-select w-auto"
                      aria-label="Filter by status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as TenderStatus | 'ALL')}
                    >
                      <option value="ALL">All statuses ({all.length})</option>
                      {STATUS_TABS.map((s) => (
                        <option key={s} value={s}>{STATUS_LABEL[s]} ({counts[s] ?? 0})</option>
                      ))}
                    </select>
                  </div>
                </div>

                {rows && shown.length === 0 ? (
                  <div className="card-body">
                    <div className="empty">
                      <div className="empty-icon"><IconInbox size={48} stroke={1.5} /></div>
                      <p className="empty-title">{all.length === 0 ? 'No tenders yet' : 'No tenders match'}</p>
                      <p className="empty-subtitle text-secondary">
                        {all.length === 0
                          ? 'Upload a bid document and tech specification to start the first tender.'
                          : 'Try another status or search.'}
                      </p>
                      {all.length === 0 && can('tender.create') && (
                        <div className="empty-action">
                          <Link href="/tenders/new" className="btn btn-primary">
                            <IconFilePlus size={20} className="me-2" /> New tender
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table card-table table-vcenter text-nowrap datatable">
                      <thead>
                        <tr>
                          <th>Bid No</th>
                          <th>Customer</th>
                          <th>Item category</th>
                          <th className="text-end">Qty</th>
                          <th>Bid end date</th>
                          <th>Status</th>
                          <th>Next action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {!rows && (
                          <tr><td colSpan={7} className="text-secondary">Loading tenders…</td></tr>
                        )}
                        {shown.map((t) => {
                          const d = daysUntil(t.bidEndDate);
                          const urgent = d != null && d >= 0 && d <= 3 && !CLOSED.includes(t.status);
                          return (
                            <tr key={t.id}>
                              <td><Link href={`/tenders/${t.id}`} className="fw-bold">{t.bidNo}</Link></td>
                              <td>{t.customerName ?? '—'}</td>
                              <td className="text-secondary">{t.itemCategory ?? '—'}</td>
                              <td className="text-end">{t.quantity ?? '—'}</td>
                              <td>
                                {fmtDate(t.bidEndDate)}
                                {d != null && !CLOSED.includes(t.status) && (
                                  <div className={`small ${urgent ? 'text-crimson fw-bold' : 'text-secondary'}`}>
                                    {d < 0 ? 'Closed' : d === 0 ? 'Closes today' : `${d} day${d === 1 ? '' : 's'} left`}
                                  </div>
                                )}
                              </td>
                              <td><span className={`badge ${STATUS_BADGE[t.status]}`}>{STATUS_LABEL[t.status]}</span></td>
                              <td className="text-secondary">{NEXT_OWNER[t.status]}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
