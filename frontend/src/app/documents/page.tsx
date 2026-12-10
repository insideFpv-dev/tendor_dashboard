'use client';

import Link from 'next/link';
import { useState } from 'react';
import { DOC_LABEL, DocList } from '@/components/Documents';
import { ListHead, ListView } from '@/components/ListView';
import { useLoad } from '@/components/ui';
import { fmtDate, type TenderDocument } from '@/lib/types';

type LibDoc = TenderDocument & {
  tenderId: string;
  tender: { id: string; bidNo: string; customerName: string | null; itemCategory: string | null };
  supplyOrder: { id: string; orderNo: string | null } | null;
};
const STAGES: [string, string][] = [['BID', 'Bid'], ['TEC', 'TEC'], ['ORDER', 'Order'], ['DELIVERY', 'Delivery'], ['ATP', 'ATP']];
const TYPE_TONE: Partial<Record<TenderDocument['type'], string>> = {
  BID_DOCUMENT: 'st-blue', TECH_SPEC: 'st-orange', ORDER_DOCUMENT: 'st-purple', DELIVERY_CHALLAN: 'st-green', ACCEPTANCE_LETTER: 'st-green',
  ATP_CERTIFICATE: 'st-green', PERFORMANCE_CERTIFICATE: 'st-green', EPBG_DOCUMENT: 'st-purple', INVOICE_DOCUMENT: 'st-purple', CRAC_CERTIFICATE: 'st-purple', PAYMENT_DOCUMENT: 'st-purple', CORRIGENDUM: 'st-orange',
};
const kb = (n: number | null) => (n == null ? '—' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Every file across the bids the user can see (brief v2 mockup 14). Click a row to preview or download it. */
export default function DocumentsPage() {
  const { data, error, reload } = useLoad<LibDoc[]>('/documents');
  const [selected, setSelected] = useState<string | null>(null);
  const sel = data?.find((d) => d.id === selected) ?? null;

  return (
    <>
      <ListHead title="Documents" sub="Every file, filed under its bid" />
      {error && <div className="alert bad" role="alert">{error}</div>}

      <ListView<LibDoc>
        rows={data}
        rowKey={(d) => d.id}
        onRow={(d) => setSelected(selected === d.id ? null : d.id)}
        selectedKey={selected}
        cards={[
          { key: 'bid', label: 'Bid', match: (d) => (d.stage ?? 'BID') === 'BID', note: 'Bid PDF, spec, application' },
          { key: 'tec', label: 'TEC', match: (d) => d.stage === 'TEC', note: 'TEC documents' },
          { key: 'order', label: 'Order and Delivery', match: (d) => d.stage === 'ORDER' || d.stage === 'DELIVERY', note: 'Order, challan, letters' },
          { key: 'atp', label: 'ATP', match: (d) => d.stage === 'ATP', note: 'Certificates and photos' },
          { key: 'dup', label: 'Duplicates', match: (d) => !!d.duplicateOf, tone: 'warn', note: 'Same file uploaded twice' },
        ]}
        filters={[
          { key: 'file', label: 'File name', kind: 'text', value: (d) => [d.fileName, d.title] },
          { key: 'bid', label: 'Bid No', kind: 'text', value: (d) => [d.tender.bidNo, d.tender.customerName] },
          { key: 'type', label: 'Type', kind: 'select', options: Object.entries(DOC_LABEL).map(([value, label]) => ({ value, label })), match: (d, v) => d.type === v },
        ]}
        sort={{ label: 'Date', value: (d) => d.uploadedAt, desc: true }}
        columns={[
          { key: 'file', label: 'File', title: true, render: (d) => d.title ?? d.fileName },
          { key: 'type', label: 'Type', render: (d) => <span className={`st ${TYPE_TONE[d.type] ?? 'st-grey'}`}>{DOC_LABEL[d.type]}{d.duplicateOf ? ' · duplicate' : ''}</span> },
          { key: 'stage', label: 'Stage', render: (d) => STAGES.find(([v]) => v === (d.stage ?? 'BID'))?.[1] ?? '—' },
          { key: 'bid', label: 'Bid', render: (d) => <Link className="mono ul" href={`/tenders/${d.tender.id}?tab=docs`} onClick={(e) => e.stopPropagation()}>{d.tender.bidNo}</Link> },
          { key: 'size', label: 'Size', num: true, render: (d) => kb(d.size) },
          { key: 'by', label: 'By', render: (d) => d.uploadedBy?.name ?? '—' },
          { key: 'date', label: 'Date', render: (d) => fmtDate(d.uploadedAt) },
        ]}
        note={data && data.length >= 500 ? 'Showing the latest 500 files. Use the filters to narrow down.' : undefined}
        empty={<><h3>No documents found</h3><div>Files uploaded on bids and supply orders appear here.</div></>}
        onClosePanel={() => setSelected(null)}
        backLabel="Documents"
        panel={sel && (
          <div className="card">
            <h2><span>{sel.title ?? sel.fileName}</span><Link className="btn sm" href={`/tenders/${sel.tender.id}?tab=docs`}>Open the bid</Link></h2>
            <DocList tender={sel.tender} docs={[sel]} onChanged={() => { setSelected(null); reload(); }} />
          </div>
        )}
      />
    </>
  );
}
