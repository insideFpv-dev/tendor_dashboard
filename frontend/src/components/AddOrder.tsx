'use client';

import { IconPlus, IconSearch, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useIntegrations, transitFor } from '@/lib/integrations';
import { addDaysIst, fmtDate, fromIstInput } from '@/lib/ist';
import { placeError, rangeError } from '@/lib/rules';
import type { DeliveryLine, WonBid } from '@/lib/types';
import { Dialog, Field } from './ui';

interface BomHit { name: string; item: string | null; itemName: string | null; isActive: boolean; isDefault: boolean }

/**
 * Step 11: the supply order for a won bid. Starts by picking the bid (only won bids without an
 * order); customer, item and quantity come from it. The final BOM comes from ERPNext when that
 * is switched on, otherwise the deliverables can be typed in (or added later on the order page).
 */
export function AddOrderDialog(props: { bids: WonBid[]; tenderId?: string; onClose: () => void; onSaved: (orderId: string) => void }) {
  const info = useIntegrations();
  const [tenderId, setTenderId] = useState(props.tenderId ?? (props.bids.length === 1 ? props.bids[0]!.id : ''));
  const bid = props.bids.find((b) => b.id === tenderId) ?? null;
  const [f, setF] = useState({ orderNo: '', orderDate: '', days: '', city: '', state: '', gem: '', qty: '', value: '', warranty: '' });
  const [file, setFile] = useState<File | null>(null);
  const [bomFile, setBomFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState('');

  /** The PDF is read as soon as it's chosen; what it finds fills only the fields still empty. */
  async function pickFile(next: File | null) {
    setFile(next);
    setReadNote('');
    if (!next) return;
    setReading(true);
    try {
      const fd = new FormData();
      fd.append('file', next);
      const r = await api<{ orderNo?: string; gemContractNo?: string; orderDate?: string; quantity?: number; orderValue?: number;
        warrantyMonths?: number; daysToDeliver?: number; deliveryCity?: string; deliveryState?: string }>('/orders/read-pdf', { body: fd });
      const found: [keyof typeof f, string | number | undefined, string][] = [
        ['orderNo', r.orderNo, 'order number'], ['gem', r.gemContractNo, 'GeM contract no.'], ['qty', r.quantity, 'quantity'],
        ['value', r.orderValue, 'order value'], ['warranty', r.warrantyMonths, 'warranty'], ['orderDate', r.orderDate, 'order date'],
        ['days', r.daysToDeliver, 'days to deliver'], ['city', r.deliveryCity, 'city'], ['state', r.deliveryState, 'state'],
      ];
      const filled: string[] = [];
      const notes: string[] = [];
      const nextF = { ...f };
      for (const [k, v, label] of found) {
        if (v == null || v === '') continue;
        if (k === 'qty' && bid?.quantity && Number(v) > bid.quantity) { notes.push(`The PDF says ${v} units, more than the ${bid.quantity} awarded on this bid.`); continue; }
        if (!String(f[k]).trim() || (k === 'qty' && String(f[k]) === String(bid?.quantity ?? ''))) { nextF[k] = String(v); filled.push(label); }
      }
      setF(nextF);
      setReadNote([filled.length ? `Filled from the PDF: ${filled.join(', ')}. Check them before saving.` : 'Nothing new could be read from this PDF.', ...notes].join(' '));
    } catch {
      setReadNote('The PDF could not be read; fill the fields in.');
    } finally {
      setReading(false);
    }
  }
  const [bom, setBom] = useState<{ name: string; lines: DeliveryLine[]; link: string | null } | null>(null);
  const [lines, setLines] = useState<DeliveryLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const erpOn = !!info?.erp.enabled && !!info.erp.configured;

  const date = fromIstInput(f.orderDate);
  const days = Number(f.days);
  const by = date && days > 0 ? addDaysIst(date, days) : null;
  const transit = transitFor(info, f.city, f.state);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const errs = { days: rangeError(f.days, 1, 3650, ' days'), city: placeError(f.city), state: placeError(f.state) };
  const ready = !!bid && f.orderNo.trim() && date && days > 0 && !!file && !Object.values(errs).some(Boolean)
    && lines.every((l) => l.section.trim() && l.item.trim() && l.orderedQty >= 0);

  async function save() {
    setBusy(true);
    setError('');
    const fd = new FormData();
    fd.append('tenderId', tenderId);
    fd.append('orderNo', f.orderNo.trim());
    fd.append('orderDate', date!);
    fd.append('daysToDeliver', String(days));
    if (f.city.trim()) fd.append('deliveryCity', f.city.trim());
    if (f.state.trim()) fd.append('deliveryState', f.state.trim());
    if (f.gem.trim()) fd.append('gemContractNo', f.gem.trim());
    if (Number(f.qty) > 0) fd.append('quantity', String(Number(f.qty)));
    if (Number(f.value) > 0) fd.append('orderValue', String(Number(f.value)));
    if (f.warranty !== '' && Number(f.warranty) >= 0) fd.append('warrantyMonths', String(Number(f.warranty)));
    if (bom) fd.append('erpBomName', bom.name);
    else if (lines.length) fd.append('linesJson', JSON.stringify(lines.map((l) => ({ section: l.section, item: l.item, orderedQty: l.orderedQty }))));
    fd.append('orderDocument', file!);
    try {
      const r = await api<{ id: string }>('/orders', { body: fd });
      // Final BOM file (optional), kept with the order's documents
      if (bomFile) {
        const bf = new FormData();
        bf.append('type', 'OTHER');
        bf.append('titlesJson', JSON.stringify(['Final BOM']));
        bf.append('files', bomFile);
        await api(`/orders/${r.id}/documents`, { body: bf }).catch(() => undefined); // the order is saved either way; the file can be added on the order page
      }
      props.onSaved(r.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Add supply order" onClose={props.onClose} wide>
      {!props.bids.length ? <p className="muted">No won bids are waiting for a supply order.</p> : (
        <>
          <section className="so-sec">
          <div className="so-sec-h"><h3>Supply Order</h3><span className="hint">From the buyer: GeM contract or supply order letter</span></div>
          <div className="form">
            <div className="field full">
              <label className="req" htmlFor="so-bid">Won bid</label>
              <select id="so-bid" value={tenderId} onChange={(e) => setTenderId(e.target.value)} disabled={!!props.tenderId}>
                <option value="">Choose a won bid…</option>
                {props.bids.map((b) => <option key={b.id} value={b.id}>{b.bidNo} · {b.customerName ?? '—'} · {b.itemCategory} × {b.quantity ?? '—'}</option>)}
              </select>
              {bid && <span className="hint">{bid.customerName} · {bid.customerAddress ?? 'address not set'} · {bid.itemCategory} × {bid.quantity ?? '—'}</span>}
            </div>
            <Field label="Order number" required value={f.orderNo} onChange={set('orderNo')} maxLength={100} />
            <Field label="GeM contract no." value={f.gem} onChange={set('gem')} maxLength={100} />
            <Field label="Order quantity" type="number" inputMode="numeric" min={1} value={f.qty} onChange={set('qty')} hint="Can't be more than the awarded quantity" />
            <Field label="Order value (₹)" type="number" inputMode="numeric" min={1} value={f.value} onChange={set('value')} hint="ePBG is 5% of this" />
            <Field label="Warranty (months)" type="number" inputMode="numeric" min={0} max={120} value={f.warranty} onChange={set('warranty')} hint="Counted from completion; reminder 90 days before it ends" />
            <Field label="Order date" required type="date" value={f.orderDate} onChange={set('orderDate')} />
            <Field label="Days to deliver" required type="number" inputMode="numeric" min={1} max={3650} value={f.days} onChange={set('days')} error={errs.days} />
            <div className="field">
              <label>Deliver at site by</label>
              <div className="calc">{by ? fmtDate(by) : '—'}{by && transit != null && <span className="hint"> · dispatch from Surat by {fmtDate(addDaysIst(by, -transit))} ({transit} days transit)</span>}</div>
            </div>
            <Field label="Delivery city" value={f.city} onChange={set('city')} error={errs.city} maxLength={80} />
            <Field label="Delivery state" value={f.state} onChange={set('state')} error={errs.state} maxLength={80}
              hint={(f.city || f.state) && transit == null ? 'Not in the transit table, so no dispatch-by date. Admin adds places under Settings.' : undefined} />
            <div className="field full">
              <label className="req" htmlFor="so-pdf">Supply order PDF</label>
              <input id="so-pdf" type="file" accept="application/pdf" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
              {reading ? <span className="hint"><span className="spin" /> Reading the PDF…</span> : readNote && <span className="hint">{readNote}</span>}
            </div>
          </div>
          </section>

          <section className="so-sec">
            <div className="so-sec-h"><h3>Final BOM</h3><span className="hint">Total deliverables: what goes to the buyer</span></div>
            {erpOn ? <BomPicker picked={bom} onPick={setBom} /> : <LinesEditor lines={lines} onChange={setLines} />}
            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="so-bom">Final BOM file</label>
              <input id="so-bom" type="file" accept=".pdf,.xls,.xlsx,.doc,.docx,.jpg,.jpeg,.png" onChange={(e) => setBomFile(e.target.files?.[0] ?? null)} />
              <span className="hint">Optional: PDF or Excel, kept with the order&apos;s documents</span>
            </div>
          </section>

          {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
          <div className="row end">
            <button type="button" className="btn" onClick={props.onClose}>Cancel</button>
            <button type="button" className="btn pri" disabled={busy || !ready} onClick={save}>{busy && <span className="spin" />} Save supply order</button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** Search Deliverables BOMs in ERPNext and preview the chosen one's sections. */
function BomPicker({ picked, onPick }: { picked: { name: string; lines: DeliveryLine[]; link: string | null } | null; onPick: (b: { name: string; lines: DeliveryLine[]; link: string | null } | null) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<BomHit[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      api<BomHit[]>(`/integrations/erp/boms?q=${encodeURIComponent(q)}`).then((h) => { setHits(h); setError(''); }).catch((e) => setError((e as Error).message));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  async function choose(name: string) {
    setLoading(name);
    setError('');
    try {
      const b = await api<{ name: string; lines: DeliveryLine[]; link: string | null }>(`/integrations/erp/boms/${encodeURIComponent(name)}`);
      onPick(b);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading('');
    }
  }
  if (picked) {
    return (
      <div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b className="mono">{picked.name}</b>
          <div className="row">
            {picked.link && <a className="btn sm" href={picked.link} target="_blank" rel="noreferrer">Open in ERPNext</a>}
            <button type="button" className="btn ghost sm" onClick={() => onPick(null)}>Choose another</button>
          </div>
        </div>
        <LinesTable lines={picked.lines} />
      </div>
    );
  }
  return (
    <div>
      <label className="inp" style={{ maxWidth: 420 }}><IconSearch className="i" stroke={1.8} /><span className="sr">Search BOMs</span>
        <input type="search" placeholder="Search Deliverables BOMs by name or item" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {error && <div className="alert bad" style={{ marginTop: 8 }}>{error}</div>}
      <ul className="list" style={{ marginTop: 6 }}>
        {hits && !hits.length && <li className="muted">No Deliverables BOMs found</li>}
        {(hits ?? []).map((h) => (
          <li key={h.name}>
            <div className="grow"><b className="mono">{h.name}</b><span>{h.itemName ?? h.item ?? ''}{h.isDefault ? ' · default' : ''}{!h.isActive ? ' · inactive' : ''}</span></div>
            <button type="button" className="btn sm" disabled={!!loading} onClick={() => choose(h.name)}>{loading === h.name && <span className="spin" />} Use this BOM</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LinesTable({ lines }: { lines: DeliveryLine[] }) {
  if (!lines.length) return <p className="muted">No items in this BOM.</p>;
  return (
    <div className="tw" style={{ margin: '8px 0 0' }}>
      <table>
        <thead><tr><th>Section</th><th>Item</th><th className="num">Qty</th></tr></thead>
        <tbody>{lines.map((l, i) => <tr key={i}><td>{l.section}</td><td className="wrap">{l.item}</td><td className="num">{l.orderedQty}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

/** Typed deliverables (when ERPNext isn't used). Sections in capitals: DRONE, CONTROLLER, GOGGLE… */
export function LinesEditor({ lines, onChange, delivered }: { lines: DeliveryLine[]; onChange: (l: DeliveryLine[]) => void; delivered?: boolean }) {
  const set = (i: number, patch: Partial<DeliveryLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <>
      {!lines.length && !delivered && <p className="hint" style={{ margin: '0 0 8px' }}>Optional now: the deliverables can also be entered on the order page.</p>}
      {lines.length > 0 && (
        <div className="tw" style={{ margin: '0 0 8px' }}>
          <table>
            <thead><tr><th style={{ width: 160 }}>Section</th><th>Item</th><th style={{ width: 110 }}>Ordered</th>{delivered && <th style={{ width: 110 }}>Delivered</th>}<th style={{ width: 48 }} /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td><input className="cin" aria-label={`Section ${i + 1}`} placeholder="DRONE" value={l.section} maxLength={60} onChange={(e) => set(i, { section: e.target.value.toUpperCase() })} /></td>
                  <td><input className="cin" aria-label={`Item ${i + 1}`} value={l.item} maxLength={300} onChange={(e) => set(i, { item: e.target.value })} /></td>
                  <td><input className="cin" aria-label={`Ordered ${i + 1}`} type="number" min={0} value={l.orderedQty} onChange={(e) => set(i, { orderedQty: Math.max(0, Math.round(Number(e.target.value))) })} /></td>
                  {delivered && (
                    <td><input className={`cin ${l.deliveredQty != null && l.deliveredQty < l.orderedQty ? 'short' : ''}`} aria-label={`Delivered ${i + 1}`} type="number" min={0}
                      value={l.deliveredQty ?? ''} onChange={(e) => set(i, { deliveredQty: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })} /></td>
                  )}
                  <td><button type="button" className="btn ghost sm" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}><IconTrash className="i" stroke={1.8} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button type="button" className="btn sm" onClick={() => onChange([...lines, { section: lines[lines.length - 1]?.section ?? 'DRONE', item: '', orderedQty: 1, deliveredQty: null }])}>
        <IconPlus className="i" stroke={2} /> Add item
      </button>
    </>
  );
}
