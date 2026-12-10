'use client';

import { IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { LinesEditor } from '@/components/AddOrder';
import { ListHead } from '@/components/ListView';
import { announceSaved, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtShort, type DeliveryLine, type Order, type OrderRow } from '@/lib/types';

/**
 * Final BOM: the deliverables for each supply order, by section (DRONE, CONTROLLER, GOGGLES…).
 * One row per supply order; a row opens its Final BOM to enter or change, with the BOM file.
 * Saved as the order's delivery lines, so the order page and delivery use the same list.
 */
export default function FinalBomPage() {
  const { can } = useAuth();
  const { data, error, reload } = useLoad<{ orders: OrderRow[] }>('/orders');
  const [open, setOpen] = useState<OrderRow | null>(null);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'missing'>('all');
  const rows = useMemo(() => (data?.orders ?? [])
    .filter((o) => only === 'all' || !o.bom?.items)
    .filter((o) => !q.trim() || [o.orderNo, o.tender.bidNo, o.tender.customerName, o.tender.itemCategory].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase()))),
  [data, q, only]);
  const missing = (data?.orders ?? []).filter((o) => !o.bom?.items).length;

  if (!can('supply_orders.view') && !can('delivery.view')) return <div className="alert bad">You do not have access to the Final BOM.</div>;
  return (
    <>
      <ListHead title="Final BOM" sub="Deliverables for each supply order, by section" />
      {error && <div className="alert bad" role="alert">{error}</div>}
      <div className="card lv-main">
        <div className="lv-filters">
          <input aria-label="Search" placeholder="Order no, bid no, customer or item" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={only === 'all'} onClick={() => setOnly('all')}>All</button>
            <button type="button" aria-pressed={only === 'missing'} onClick={() => setOnly('missing')}>Not entered{missing > 0 && <span className="cnt">{missing}</span>}</button>
          </div>
        </div>
        {!data ? <div className="empty"><span className="spin" /></div> : !rows.length ? (
          <div className="empty"><h3>No supply orders here</h3><div>A Final BOM is entered once a supply order is added.</div></div>
        ) : (
          <table className="lv-table fb-table">
            <thead><tr><th>Supply Order</th><th>Customer</th><th>Item</th><th>Qty</th><th>Final BOM</th><th>File</th><th>Deliver By</th><th className="num">Action</th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id} onClick={() => setOpen(o)}>
                  <td className="title"><Link href={`/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.orderNo ?? '—'}</Link><small className="ph-of mono">{o.tender.bidNo}</small></td>
                  <td>{o.tender.customerName ?? '—'}</td>
                  <td>{o.tender.itemCategory ?? '—'}</td>
                  <td>{o.quantity ?? o.tender.quantity ?? '—'}</td>
                  <td>{o.bom?.items ? <span className="st st-green">{o.bom.sections} section{o.bom.sections === 1 ? '' : 's'} · {o.bom.items} item{o.bom.items === 1 ? '' : 's'}</span>
                    : <span className="st st-orange">Not entered</span>}</td>
                  <td>{o.bom?.file ? 'Attached' : <span className="muted">—</span>}</td>
                  <td>{fmtShort(o.deliverBy, false)}</td>
                  <td className="num"><button type="button" className="linkish strong" onClick={(e) => { e.stopPropagation(); setOpen(o); }}>{o.bom?.items ? 'View →' : 'Enter →'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {open && <BomDrawer row={open} onClose={() => setOpen(null)} onSaved={() => { reload(); }} />}
    </>
  );
}

function BomDrawer({ row, onClose, onSaved }: { row: OrderRow; onClose: () => void; onSaved: () => void }) {
  const { can } = useAuth();
  const { data: o, reload } = useLoad<Order>(`/orders/${row.id}`);
  const [lines, setLines] = useState<DeliveryLine[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (o && lines == null) setLines(o.delivery?.lines ?? []); }, [o, lines]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const editable = !!o && (o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY') && can('supply_orders.edit');
  const files = (o?.documents ?? []).filter((d) => d.type === 'OTHER' && d.title === 'Final BOM');
  const bad = (lines ?? []).some((l) => !l.item.trim());

  async function save() {
    if (!o || !lines) return;
    setBusy(true);
    setError('');
    try {
      await api(`/orders/${o.id}/final-bom`, { method: 'PUT', body: { lines: lines.map((l) => ({ section: l.section, item: l.item, orderedQty: l.orderedQty, deliveredQty: l.deliveredQty })) } });
      if (file) {
        const fd = new FormData();
        fd.append('type', 'OTHER');
        fd.append('titlesJson', JSON.stringify(['Final BOM']));
        fd.append('files', file);
        await api(`/orders/${o.id}/documents`, { body: fd });
        setFile(null);
      }
      announceSaved('Final BOM saved');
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
            <div className="bp-eyebrow">Final BOM · {row.tender.bidNo}</div>
            <h2 id="fb-t">{row.orderNo ?? 'Supply order'}</h2>
            <div className="bp-dsub"><span className="muted">{row.tender.customerName ?? '—'} · {row.tender.itemCategory ?? '—'} × {row.quantity ?? row.tender.quantity ?? '—'}</span>
              <Link className="linkish" href={`/orders/${row.id}`}>Open supply order ↗</Link></div>
          </div>
          <button type="button" className="bp-x" aria-label="Close" onClick={onClose}><IconX className="i" stroke={2} /></button>
        </header>
        <div className="bp-db">
          {!o || lines == null ? <span className="spin" /> : editable ? (
            <>
              <LinesEditor lines={lines} onChange={setLines} />
              <div className="field" style={{ marginTop: 16 }}>
                <label htmlFor="fb-file">Final BOM file</label>
                {files.length > 0 && <span className="hint">Attached: {files.map((d) => d.fileName).join(', ')}</span>}
                <input id="fb-file" type="file" accept=".pdf,.xls,.xlsx,.doc,.docx,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <span className="hint">Optional: PDF or Excel, kept with the order&apos;s documents</span>
              </div>
            </>
          ) : lines.length ? (
            <div className="tw">
              <table>
                <thead><tr><th>Section</th><th>Item</th><th className="num">Ordered</th><th className="num">Delivered</th></tr></thead>
                <tbody>{lines.map((l, i) => <tr key={i}><td>{l.section}</td><td className="wrap">{l.item}</td><td className="num">{l.orderedQty}</td><td className="num">{l.deliveredQty ?? '—'}</td></tr>)}</tbody>
              </table>
            </div>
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
