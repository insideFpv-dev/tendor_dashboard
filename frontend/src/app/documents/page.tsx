'use client';

import { IconSearch } from '@tabler/icons-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DOC_LABEL, DocList } from '@/components/Documents';
import { useLoad } from '@/components/ui';
import type { TenderDocument } from '@/lib/types';

type LibDoc = TenderDocument & {
  tenderId: string;
  tender: { id: string; bidNo: string; customerName: string | null; itemCategory: string | null };
  supplyOrder: { id: string; orderNo: string | null } | null;
};
const STAGES = [['', 'All stages'], ['BID', 'Bid'], ['TEC', 'TEC'], ['ORDER', 'Supply order'], ['DELIVERY', 'Delivery'], ['ATP', 'ATP']] as const;

/** Every file across the tenders the user can see, filed under its tender. */
export default function DocumentsPage() {
  const [type, setType] = useState('');
  const [stage, setStage] = useState('');
  const [q, setQ] = useState('');
  const [dupes, setDupes] = useState(false);
  const qs = new URLSearchParams({ ...(type ? { type } : {}), ...(stage ? { stage } : {}), ...(q.trim() ? { q: q.trim() } : {}) }).toString();
  const { data, error, reload } = useLoad<LibDoc[]>(`/documents${qs ? `?${qs}` : ''}`);
  const groups = useMemo(() => {
    const m = new Map<string, { tender: LibDoc['tender']; docs: LibDoc[] }>();
    for (const d of (data ?? []).filter((x) => !dupes || x.duplicateOf)) {
      const g = m.get(d.tender.id) ?? { tender: d.tender, docs: [] };
      g.docs.push(d);
      m.set(d.tender.id, g);
    }
    return [...m.values()];
  }, [data, dupes]);
  const dupeCount = (data ?? []).filter((d) => d.duplicateOf).length;

  return (
    <>
      <div className="ph">
        <div>
          <h1>Documents</h1>
          <p>Every file across the bids you can see, filed under its bid. The same file uploaded twice on a bid is flagged.</p>
        </div>
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}
      <div className="toolbar" style={{ margin: 0 }}>
        <label className="inp"><IconSearch className="i" stroke={1.8} /><span className="sr">Search</span>
          <input type="search" placeholder="File name, title or bid no." value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <select aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)}>{STAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {Object.entries(DOC_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button type="button" className="chip" aria-pressed={dupes} onClick={() => setDupes(!dupes)}>Duplicates only<b>{dupeCount}</b></button>
        <span className="hint">{data ? `${data.length} file${data.length === 1 ? '' : 's'}${data.length === 500 ? ' (first 500; narrow the search)' : ''}` : ''}</span>
      </div>
      {data && !groups.length && <div className="card empty"><h3>No documents found</h3><div>Try another stage, type or search.</div></div>}
      {groups.map((g) => (
        <div key={g.tender.id} className="card">
          <h2>
            <span><Link className="mono" href={`/tenders/${g.tender.id}?tab=docs`}>{g.tender.bidNo}</Link> <small>{g.tender.customerName ?? g.tender.itemCategory ?? ''}</small></span>
            <small>{g.docs.length} file{g.docs.length === 1 ? '' : 's'}</small>
          </h2>
          <DocList tender={g.tender} docs={g.docs} onChanged={reload} />
        </div>
      ))}
    </>
  );
}
