'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { STATUS_LABEL, STATUS_TABS, type TenderRow, type TenderStatus } from '@/lib/types';

export default function Dashboard() {
  const { can } = useAuth();
  const [tab, setTab] = useState<TenderStatus | 'ALL'>('ALL');
  const [rows, setRows] = useState<TenderRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    api<TenderRow[]>(`/tenders${tab === 'ALL' ? '' : `?status=${tab}`}`).then(setRows).catch(() => {});
  }, [tab]);

  useEffect(() => {
    if (can('tender.view_all')) api<Record<string, number>>('/tenders/counts').then(setCounts).catch(() => {});
  }, [can]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Tenders</h1>
        {can('tender.create') && <Link href="/tenders/new" className="btn">+ New tender</Link>}
      </div>

      <div className="flex flex-wrap gap-2">
        <Tab active={tab === 'ALL'} onClick={() => setTab('ALL')}>All</Tab>
        {STATUS_TABS.map((s) => (
          <Tab key={s} active={tab === s} onClick={() => setTab(s)}>
            {STATUS_LABEL[s]} {counts[s] ? `(${counts[s]})` : ''}
          </Tab>
        ))}
      </div>

      <table className="w-full overflow-hidden rounded-xl bg-white text-left">
        <thead className="bg-ink text-white">
          <tr>
            <th className="p-3">Bid No</th><th className="p-3">Customer</th><th className="p-3">Item category</th>
            <th className="p-3">Qty</th><th className="p-3">Bid end date</th><th className="p-3">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className="border-b hover:bg-gray-50">
              <td className="p-3"><Link href={`/tenders/${t.id}`} className="font-semibold underline">{t.bidNo}</Link></td>
              <td className="p-3">{t.customerName}</td>
              <td className="p-3">{t.itemCategory}</td>
              <td className="p-3">{t.quantity}</td>
              <td className="p-3">{t.bidEndDate ? new Date(t.bidEndDate).toLocaleDateString('en-IN') : '-'}</td>
              <td className="p-3">{STATUS_LABEL[t.status]}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td className="p-6 text-gray-600" colSpan={6}>No tenders here</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function Tab(props: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      className={`rounded-full px-4 py-1.5 text-sm font-semibold ${props.active ? 'bg-brand text-white' : 'bg-white border text-ink hover:border-ink'}`}
    >
      {props.children}
    </button>
  );
}
