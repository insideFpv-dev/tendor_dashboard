'use client';

import { IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { LinesEditor } from '@/components/AddOrder';
import { ListHead } from '@/components/ListView';
import { announceSaved, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtShort, type DeliveryLine } from '@/lib/types';

interface BomRow {
  tenderId: string; bidNo: string; customerName: string | null; itemCategory: string | null; quantity: number | null; state: string;
  owner: { id: string; name: string } | null; openedBy: string;
  order: { id: string; orderNo: string | null; stage: string; deliverBy: string } | null;
  bom: { sections: number; items: number; units: number; file: boolean }; locked: boolean;
}
interface BomDetail {
  tenderId: string; bidNo: string; customerName: string | null; itemCategory: string | null; quantity: number | null;
  order: { id: string; orderNo: string | null; stage: string } | null;
  lines: DeliveryLine[]; files: { id: string; fileName: string; uploadedAt: string }[]; locked: boolean;
}

export default function FinalBomPage() {
  return <Suspense><FinalBom /></Suspense>;
}

/**
 * Final BOM: the deliverables for each bid, by section (DRONE, CONTROLLER, GOGGLES…). A bid shows up
 * as soon as insideFPV is L1 in the reverse auction or it has a supply order, whichever is first.
 * The list is linked to the supply order: entering the order copies it, and saving it later updates
 * the order's delivery list.
 */
function FinalBom() {
  const { can } = useAuth();
  const params = useSearchParams();
  const { data, error, reload } = useLoad<BomRow[]>('/final-bom');
  const [open, setOpen] = useState<string | null>(params.get('bid'));
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'missing'>('all');
  const rows = useMemo(() => (data ?? [])
    .filter((o) => only === 'all' || !o.bom.items)
    .filter((o) => !q.trim() || [o.order?.orderNo, o.bidNo, o.customerName, o.itemCategory].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase()))),
  [data, q, only]);
  const missing = (data ?? []).filter((o) => !o.bom.items).length;

  if (!can('final_bom.view')) return <div className="alert bad">You do not have access to the Final BOM.</div>;
  return (
    <>
      <ListHead title="Final BOM" sub="Opens at L1 in the reverse auction or the supply order, whichever is first" />
      {error && <div className="alert bad" role="alert">{error}</div>}
      <div className="card lv-main">
        <div className="lv-filters">
          <input aria-label="Search" placeholder="Bid no, order no, customer or item" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={only === 'all'} onClick={() => setOnly('all')}>All</button>
            <button type="button" aria-pressed={only === 'missing'} onClick={() => setOnly('missing')}>Not entered{missing > 0 && <span className="cnt">{missing}</span>}</button>
          </div>
        </div>
        {!data ? <div className="empty"><span className="spin" /></div> : !rows.length ? (
          <div className="empty"><h3>Nothing here yet</h3><div>A bid appears here once insideFPV is L1 in the reverse auction or it has a supply order.</div></div>
        ) : (
          <table className="lv-table fb-table">
            <thead><tr><th>Bid</th><th>Customer</th><th>Item</th><th>Qty</th><th>Supply Order</th><th>Final BOM</th><th>File</th><th className="num">Action</th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.tenderId} onClick={() => setOpen(o.tenderId)}>
                  <td className="title"><Link className="mono" href={`/tenders/${o.tenderId}`} onClick={(e) => e.stopPropagation()}>{o.bidNo}</Link><small className="ph-of">{o.openedBy}</small></td>
                  <td>{o.customerName ?? '—'}</td>
                  <td>{o.itemCategory ?? '—'}</td>
                  <td>{o.quantity ?? '—'}</td>
                  <td>{o.order ? <><Link href={`/orders/${o.order.id}`} onClick={(e) => e.stopPropagation()}>{o.order.orderNo ?? 'Order'}</Link><small className="ph-of">Deliver by {fmtShort(o.order.deliverBy, false)}</small></>
                    : <span className="muted">Not yet</span>}</td>
                  <td>{o.bom.items ? <span className="st st-green">{o.bom.sections} section{o.bom.sections === 1 ? '' : 's'} · {o.bom.items} item{o.bom.items === 1 ? '' : 's'}</span>
                    : <span className="st st-orange">Not entered</span>}</td>
                  <td>{o.bom.file ? 'Attached' : <span className="muted">—</span>}</td>
                  <td className="num"><button type="button" className="linkish strong" onClick={(e) => { e.stopPropagation(); setOpen(o.tenderId); }}>
                    {o.bom.items || o.locked || !can('final_bom.edit') ? 'View →' : 'Enter →'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {open && <BomDrawer tenderId={open} onClose={() => setOpen(null)} onSaved={reload} />}
    </>
  );
}

function BomDrawer({ tenderId, onClose, onSaved }: { tenderId: string; onClose: () => void; onSaved: () => void }) {
  const { can } = useAuth();
  const { data: d, error: loadError, reload } = useLoad<BomDetail>(`/final-bom/${tenderId}`);
  const [lines, setLines] = useState<DeliveryLine[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (d && lines == null) setLines(d.lines); }, [d, lines]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const editable = !!d && !d.locked && can('final_bom.edit');
  const bad = (lines ?? []).some((l) => !l.item.trim());

  async function save() {
    if (!d || !lines) return;
    setBusy(true);
    setError('');
    try {
      await api(`/final-bom/${d.tenderId}`, { method: 'PUT', body: { lines: lines.map((l) => ({ section: l.section, item: l.item, orderedQty: l.orderedQty })) } });
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        await api(`/final-bom/${d.tenderId}/file`, { body: fd });
        setFile(null);
      }
      announceSaved(d.order ? 'Final BOM saved; the supply order’s delivery list updated' : 'Final BOM saved; it goes into the supply order when that is entered');
      reload();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bp-ov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="bp-drawer wide" role="dialog" aria-modal="true" aria-labelledby="fb-t">
        <header className="bp-dh">
          <div>
            <div className="bp-eyebrow">Final BOM</div>
            <h2 id="fb-t" className="mono">{d?.bidNo ?? '…'}</h2>
            {d && (
              <div className="bp-dsub">
                <span className="muted">{d.customerName ?? '—'} · {d.itemCategory ?? '—'} × {d.quantity ?? '—'}</span>
                {d.order ? <Link className="linkish" href={`/orders/${d.order.id}`}>Supply order {d.order.orderNo ?? ''} ↗</Link> : <span className="muted">No supply order yet</span>}
              </div>
            )}
          </div>
          <button type="button" className="bp-x" aria-label="Close" onClick={onClose}><IconX className="i" stroke={2} /></button>
        </header>
        <div className="bp-db">
          {loadError ? <div className="alert bad">{loadError}</div> : !d || lines == null ? <span className="spin" /> : editable ? (
            <>
              <LinesEditor lines={lines} onChange={setLines} />
              <div className="field" style={{ marginTop: 16 }}>
                <label htmlFor="fb-file">Final BOM file</label>
                {d.files.length > 0 && <span className="hint">Attached: {d.files.map((f) => f.fileName).join(', ')}</span>}
                <input id="fb-file" type="file" accept=".pdf,.xls,.xlsx,.doc,.docx,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <span className="hint">Optional: PDF or Excel, kept with the bid&apos;s documents</span>
              </div>
            </>
          ) : lines.length ? (
            <>
              {d.locked && <p className="muted" style={{ marginTop: 0 }}>The delivery is done, so the Final BOM can no longer change.</p>}
              <div className="tw">
                <table>
                  <thead><tr><th>Section</th><th>Item</th><th className="num">Ordered</th>{d.order && <th className="num">Delivered</th>}</tr></thead>
                  <tbody>{lines.map((l, i) => <tr key={i}><td>{l.section}</td><td className="wrap">{l.item}</td><td className="num">{l.orderedQty}</td>{d.order && <td className="num">{l.deliveredQty ?? '—'}</td>}</tr>)}</tbody>
                </table>
              </div>
            </>
          ) : <p className="muted">No Final BOM entered.</p>}
          {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
        </div>
        <footer className="bp-df">
          <button type="button" className="btn" onClick={onClose}>Close</button>
          {editable && <button type="button" className="btn pri" disabled={busy || bad} onClick={save}>{busy && <span className="spin" />} Save Final BOM</button>}
        </footer>
      </section>
    </div>
  );
}
