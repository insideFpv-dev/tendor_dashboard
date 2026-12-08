'use client';

import { IconCheck, IconExternalLink, IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LinesEditor } from '@/components/AddOrder';
import { Activity } from '@/components/Activity';
import { AtpFiles, OfflineStrip, sendOrKeep } from '@/components/AtpOnSite';
import { DocList, DocUploader } from '@/components/Documents';
import { PeoplePicker } from '@/components/PeoplePicker';
import { EntryPassTable } from '@/components/TenderExtras';
import { setCrumb } from '@/components/TopBar';
import { announceSaved, Dialog, Fact, Field, Footer, ofRole, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIntegrations, transitFor } from '@/lib/integrations';
import { addDaysIst, addMonthsIst, fmtDate, fmtDateTime, fromIstInput, toIstInput } from '@/lib/ist';
import { amountError, placeError, rangeError } from '@/lib/rules';
import { inr, ORDER_PILL, type DeliveryLine, type Employee, type Order, type TenderDocument, orderDefaults } from '@/lib/types';

type OTab = 'details' | 'epbg' | 'delivery' | 'atp' | 'payment';
const OTAB_OF_STAGE: Record<string, OTab> = { SUPPLY_ORDER: 'details', DELIVERY: 'delivery', ATP: 'atp', COMPLETED: 'payment', INVOICED: 'payment', PAYMENT_RECEIVED: 'payment' };

/** One supply order (steps 11–16): ePBG, delivery in lots, ATP, CRAC and invoice, payment. */
export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const { data: raw, error, reload } = useLoad<Order>(`/orders/${id}`);
  const o = orderDefaults(raw);
  const info = useIntegrations();
  const [editing, setEditing] = useState(false);
  const search = useSearchParams();
  const [tab, setTab] = useState<OTab | null>((search.get('tab') as OTab | null) ?? null);
  useEffect(() => { if (o) setCrumb(o.orderNo ?? 'New order'); }, [o?.orderNo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!o) return <div className="muted"><span className="spin" /> Loading order…</div>;

  const docs = (type: TenderDocument['type']) => o.documents.filter((d) => d.type === type);
  const removeDoc = async (d: TenderDocument) => { await api(`/orders/${o.id}/documents/${d.id}`, { method: 'DELETE' }); };
  const atpEvent = o.calendarEvents.find((e) => e.kind === 'ATP');
  const early = o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY';
  const paidOrInvoiced = o.stage === 'INVOICED' || o.stage === 'PAYMENT_RECEIVED';
  const strip: { label: string; done: boolean; now: boolean; tab: OTab }[] = [
    { label: 'Supply Order', done: o.stage !== 'SUPPLY_ORDER', now: o.stage === 'SUPPLY_ORDER', tab: 'details' },
    { label: 'ePBG', done: !!o.epbg, now: !o.epbg && o.stage !== 'SUPPLY_ORDER', tab: 'epbg' },
    { label: 'Delivery', done: !!o.delivery?.doneAt, now: o.stage === 'DELIVERY', tab: 'delivery' },
    { label: 'ATP · Completed', done: !!o.atp?.completedAt, now: o.stage === 'ATP', tab: 'atp' },
    { label: 'CRAC & Invoice', done: paidOrInvoiced, now: o.stage === 'COMPLETED', tab: 'payment' },
    { label: 'Payment Received', done: o.stage === 'PAYMENT_RECEIVED', now: o.stage === 'INVOICED', tab: 'payment' },
    { label: 'Warranty', done: !!o.warrantyEndsOn && new Date(o.warrantyEndsOn) < new Date(), now: o.stage === 'PAYMENT_RECEIVED' && !!o.warrantyEndsOn && new Date(o.warrantyEndsOn) >= new Date(), tab: 'details' },
  ];
  const tabs: { id: OTab; label: string; show: boolean }[] = [
    { id: 'details', label: 'Details', show: true },
    { id: 'epbg', label: 'ePBG', show: can('epbg.view') },
    { id: 'delivery', label: 'Delivery', show: can('delivery.view') },
    { id: 'atp', label: 'ATP', show: can('atp.view') },
    { id: 'payment', label: 'CRAC & Payment', show: can('payment.view') },
  ];
  const shown = tabs.filter((x) => x.show);
  const fallback = OTAB_OF_STAGE[o.stage] ?? 'details';
  const active: OTab = tab ?? (shown.some((x) => x.id === fallback) ? fallback : 'details');
  const lots = o.consignments.length;
  const lotNow = o.consignments.find((c) => c.status !== 'DELIVERED');
  const deadlines: [string, string][] = [];
  if (early) deadlines.push([lotNow && lots > 1 ? `Lot ${lotNow.lot} deliver by` : 'Deliver by', o.deliverBy]);
  if (o.epbg) deadlines.push(['ePBG valid until', o.epbg.validUntil]);
  if (o.stage === 'COMPLETED' && o.cracDue) deadlines.push(['CRAC expected by', o.cracDue]);
  if (o.invoice?.expectedPaymentOn && o.stage === 'INVOICED') deadlines.push(['Payment expected', o.invoice.expectedPaymentOn]);
  if (o.warrantyEndsOn) deadlines.push(['Warranty ends', o.warrantyEndsOn]);

  return (
    <>
      <div className="fv-head">
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <h1>{o.tender.customerName ?? `${o.tender.itemCategory} × ${o.quantity ?? o.tender.quantity ?? '—'}`}</h1>
          <span className={ORDER_PILL[o.stage]}>● {o.stageLabel}{o.stage === 'DELIVERY' && lots > 1 && lotNow ? ` · lot ${lotNow.lot} of ${lots}` : ''}</span>
          <span className="mono muted">{o.orderNo ?? 'New order'}</span>
        </div>
        <div className="row">
          {early && can('supply_orders.edit') && <button type="button" className="btn" onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> Edit order</button>}
        </div>
      </div>

      <div className="fv">
        <aside className="fv-side">
          <div className="fs">
            <div className="fs-l">From Bid</div>
            <Link className="mono" href={`/tenders/${o.tender.id}`}>{o.tender.bidNo}</Link>
            {o.orderValue && <span className="hint">Order value {inr(o.orderValue)}</span>}
          </div>
          <div className="fs">
            <div className="fs-l">Owner</div>
            <div>{o.tender.owner?.name ?? '—'}</div>
          </div>
          <div className="fs">
            <div className="fs-l">Attachments · {o.documents.length}</div>
            {o.documents.slice(0, 5).map((d) => <div key={d.id} className="fs-file">{d.title ?? d.fileName}</div>)}
          </div>
          {deadlines.length > 0 && (
            <div className="fs">
              <div className="fs-l">Next Deadlines</div>
              {deadlines.map(([k, v]) => <div key={k}>{k} · <b>{fmtDate(v)}</b></div>)}
            </div>
          )}
          <div className="fs">
            <div className="fs-l">Next</div>
            <div><b>{o.next.who}:</b> {o.next.text}</div>
            {o.stage === 'SUPPLY_ORDER' && can('supply_orders.edit') && <ConfirmOrder o={o} reload={reload} />}
          </div>
        </aside>
        <div className="fv-main">
          <div className="card fv-card">
            <div className="wf" aria-label="Order stages">
              {strip.map((x) => (
                <button key={x.label} type="button" className={`wf-s ${x.done ? 'done' : ''}${x.now ? ' cur' : ''}`} disabled={!shown.some((t) => t.id === x.tab)} onClick={() => setTab(x.tab)}>{x.label}</button>
              ))}
            </div>
            <div className="tabs" role="tablist">
              {shown.map((x) => <button key={x.id} type="button" role="tab" aria-selected={active === x.id} onClick={() => setTab(x.id)}>{x.label}</button>)}
            </div>
            <div className="fv-body">
              {active === 'details' && (
                <div className="g">
                  <div>
                    <h3 className="sub" style={{ marginTop: 0 }}>Supply Order <span className="hint">· Step 11</span></h3>
                    <dl className="facts">
                      <Fact t="Order no." v={<span className="mono">{o.orderNo}</span>} />
                      <Fact t="GeM contract no." v={o.gemContractNo ? <span className="mono">{o.gemContractNo}</span> : null} />
                      <Fact t="Order date" v={fmtDate(o.orderDate)} />
                      <Fact t="Quantity" v={o.quantity ?? o.tender.quantity} />
                      {o.awardedQty != null && <Fact t="Awarded (matching offer)" v={o.awardedQty} />}
                      {o.orderValue && <Fact t="Order value" v={inr(o.orderValue)} />}
                      <Fact t="Days to deliver" v={o.daysToDeliver} />
                      <Fact t="Deliver at site by" v={<>{fmtDate(o.deliverBy)}{early && o.deliverByDays != null && <span className={`sub-line ${o.deliverByDays < 0 ? 'red' : o.deliverByDays <= 7 ? 'amber' : ''}`}>{o.deliverByDays < 0 ? `${-o.deliverByDays} days late` : `${o.deliverByDays} days left`}</span>}</>} />
                      <Fact t="Dispatch from Surat by" v={o.dispatchBy ? <>{fmtDate(o.dispatchBy)}<span className="sub-line">{o.transitDays} days transit</span></> : 'Place not in the transit table'} />
                      <Fact t="Delivery place" v={[o.deliveryCity, o.deliveryState].filter(Boolean).join(', ')} />
                      <Fact t="Warranty" v={o.warrantyMonths ? `${o.warrantyMonths} months${o.warrantyEndsOn ? `, ends ${fmtDate(o.warrantyEndsOn)}` : ' from completion'}` : null} />
                      <Fact t="Final BOM" v={o.erpBomName ? (o.erpLink ? <a href={o.erpLink} target="_blank" rel="noreferrer" className="mono">{o.erpBomName} <IconExternalLink size={13} /></a> : <span className="mono">{o.erpBomName}</span>) : null} />
                    </dl>
                    {o.erpError && <div className="alert warn" style={{ marginTop: 10 }}>Bid no. and customer were not written to ERPNext: {o.erpError}</div>}
                  </div>
                  <div className="subcard">
                    <h3 className="sub">Supply Order Documents</h3>
                    <DocList tender={o.tender} docs={docs('ORDER_DOCUMENT')} canRemove={early && can('supply_orders.edit') && docs('ORDER_DOCUMENT').length > 1} onRemove={removeDoc} onChanged={reload} empty="No order PDF yet" />
                    {early && can('supply_orders.edit') && <div style={{ marginTop: 10 }}><DocUploader tender={o.tender} type="ORDER_DOCUMENT" endpoint={`/orders/${o.id}/documents`} label="Attach the order PDF or an amendment" onDone={reload} /></div>}
                  </div>
                  <ExtensionsCard o={o} reload={reload} />
                  <QuantityCard o={o} reload={reload} removeDoc={removeDoc} />
                </div>
              )}
              {active === 'epbg' && <EpbgSection o={o} reload={reload} removeDoc={removeDoc} />}
              {active === 'delivery' && (
                <div className="g">
                  <LotsCard o={o} reload={reload} />
                  <DeliverySection o={o} reload={reload} removeDoc={removeDoc} canva={info?.canvaAcceptanceTemplateUrl ?? null} erpOn={!!info?.erp.enabled && !!info?.erp.configured} />
                </div>
              )}
              {active === 'atp' && <AtpSection o={o} reload={reload} removeDoc={removeDoc} google={info?.calendar.on ? (atpEvent?.syncError ? 'error' : atpEvent?.googleEventId ? 'sent' : 'pending') : null} />}
              {active === 'payment' && (
                <div className="g">
                  <InvoiceSection o={o} reload={reload} removeDoc={removeDoc} />
                  <PaymentSection o={o} reload={reload} />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {!!o.activityLogs?.length && <div style={{ marginTop: 16 }}><Activity logs={o.activityLogs} /></div>}
      {editing && <EditOrder o={o} transit={(c, s) => transitFor(info, c, s)} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </>
  );
}

/** Runs a save, shows the toast, reloads. */
function useRun(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(fn: () => Promise<unknown>, msg = 'Saved') {
    setBusy(true);
    setError('');
    try { await fn(); announceSaved(msg); reload(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  return { busy, error, run };
}

// ───────────── Step 12 · ePBG (Accounts) ─────────────

function EpbgSection({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const e = o.epbg;
  const canEdit = can('epbg.edit') && o.stage !== 'SUPPLY_ORDER';
  const [editing, setEditing] = useState(false);
  const today = toIstInput(new Date().toISOString(), 'date');
  const [f, setF] = useState({
    number: e?.number ?? '', bank: e?.bank ?? '', amount: e?.amount ?? (o.epbgSuggested ? String(o.epbgSuggested) : ''),
    submittedOn: toIstInput(e?.submittedOn ?? null, 'date') || today,
    validUntil: toIstInput(e?.validUntil ?? null, 'date') || (o.epbgValidMonths ? toIstInput(addMonthsIst(new Date().toISOString(), o.epbgValidMonths), 'date') : ''),
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(() => { setEditing(false); reload(); });
  const files = o.documents.filter((d) => d.type === 'EPBG_DOCUMENT');
  return (
    <div className={`stepcard ${e ? 'done' : o.stage !== 'SUPPLY_ORDER' ? 'now' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 12 · Accounts · alongside delivery</div><h2 style={{ margin: '2px 0 0' }}>ePBG</h2></div>
        {e ? <span className="pill p-good">Submitted {fmtDate(e.submittedOn)}</span> : <span className="pill p-info">{o.stage === 'SUPPLY_ORDER' ? 'Locked' : 'Now'}</span>}
      </div>
      {canEdit && (editing || !e) ? (
        <>
          <div className="form">
            <Field label="ePBG number" required value={f.number} onChange={set('number')} maxLength={60} />
            <Field label="Bank" required value={f.bank} onChange={set('bank')} maxLength={120} />
            <Field label="Amount (₹)" required type="number" min={1} value={f.amount} onChange={set('amount')} error={f.amount ? amountError(f.amount) : ''} hint={o.epbgSuggested ? `Suggested ${inr(o.epbgSuggested)} (5% of the order value)` : undefined} />
            <Field label="Submitted on" required type="date" value={f.submittedOn} onChange={set('submittedOn')} />
            <Field label="Valid until" required type="date" value={f.validUntil} onChange={set('validUntil')} hint={o.epbgValidMonths ? `Bid asks for ${o.epbgValidMonths} months. A reminder goes 60 days before expiry.` : 'A reminder goes 60 days before expiry.'} />
          </div>
          <Footer error={error} busy={busy} label="Save ePBG" disabled={!f.number.trim() || !f.bank.trim() || !f.amount || !!amountError(f.amount) || !f.submittedOn || !f.validUntil}
            onClick={() => run(() => api(`/orders/${o.id}/epbg`, { method: 'PUT', body: { number: f.number.trim(), bank: f.bank.trim(), amount: Number(f.amount), submittedOn: fromIstInput(f.submittedOn), validUntil: fromIstInput(f.validUntil) } }), 'ePBG saved')}>
            {e && <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>}
          </Footer>
        </>
      ) : e ? (
        <>
          <dl className="facts">
            <Fact t="ePBG number" v={e.number ? <span className="mono">{e.number}</span> : null} />
            <Fact t="Bank" v={e.bank} />
            <Fact t="Amount" v={inr(e.amount)} />
            <Fact t="Submitted on" v={fmtDate(e.submittedOn)} />
            <Fact t="Valid until" v={fmtDate(e.validUntil)} />
          </dl>
          {canEdit && <div className="row end"><button type="button" className="btn sm" onClick={() => setEditing(true)}>Change</button></div>}
        </>
      ) : <p className="muted" style={{ margin: 0 }}>{o.stage === 'SUPPLY_ORDER' ? 'Opens once the supply order is confirmed.' : 'Waiting for Accounts.'}</p>}
      {(files.length > 0 || canEdit) && (
        <div className="subcard">
          <h3 className="sub">ePBG document</h3>
          <DocList tender={o.tender} docs={files} canRemove={canEdit} onRemove={removeDoc} onChanged={reload} empty="Not attached yet" />
          {canEdit && <div style={{ marginTop: 10 }}><DocUploader tender={o.tender} type="EPBG_DOCUMENT" endpoint={`/orders/${o.id}/documents`} label="Attach the ePBG" onDone={reload} /></div>}
        </div>
      )}
    </div>
  );
}

// ───────────── Step 13 · lots (consignments) ─────────────

const LOT_PILL = { PLANNED: 'p-mute', DISPATCHED: 'p-info', DELIVERED: 'p-good' } as const;
const LOT_LABEL = { PLANNED: 'Planned', DISPATCHED: 'Dispatched', DELIVERED: 'Delivered' } as const;

function LotsCard({ o, reload }: { o: Order; reload: () => void }) {
  const { can } = useAuth();
  const editable = (o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER') && can('delivery.edit');
  const [edit, setEdit] = useState<Order['consignments'][number] | 'new' | null>(null);
  const challans = o.documents.filter((d) => d.type === 'DELIVERY_CHALLAN');
  const total = o.quantity ?? o.tender.quantity;
  if (!o.consignments.length && !editable) return null;
  return (
    <div>
      <h3 className="sub" style={{ marginTop: 0 }}>Consignments <span className="hint">· Large orders can ship in lots; each lot has its own challan and quantity{total ? ` · ${o.deliveredQty ?? 0} of ${total} delivered` : ''}</span></h3>
      {o.consignments.length > 0 && (
        <div className="tw">
          <table>
            <thead><tr><th style={{ width: 40 }}>No.</th><th>Lot</th><th>Dispatch date</th><th className="num">Qty</th><th>Challan</th><th>Status</th>{editable && <th />}</tr></thead>
            <tbody>
              {o.consignments.map((c, i) => (
                <tr key={c.id}>
                  <td className="muted">{i + 1}</td><td>{c.lot}</td><td>{c.dispatchDate ? fmtDate(c.dispatchDate) : '—'}</td><td className="num">{c.qty}</td>
                  <td>{c.challanDocId ? (challans.find((d) => d.id === c.challanDocId)?.fileName ?? 'Attached') : '—'}</td>
                  <td><span className={`pill ${LOT_PILL[c.status]}`}>● {LOT_LABEL[c.status]}{c.deliveredOn ? ` ${fmtDate(c.deliveredOn)}` : ''}</span></td>
                  {editable && <td><button type="button" className="btn sm" onClick={() => setEdit(c)}>Edit</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editable && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setEdit('new')}>Add lot</button>}
      {edit && <LotDialog o={o} lot={edit === 'new' ? null : edit} reload={reload} onClose={() => setEdit(null)} />}
    </div>
  );
}

function LotDialog({ o, lot, reload, onClose }: { o: Order; lot: Order['consignments'][number] | null; reload: () => void; onClose: () => void }) {
  const [f, setF] = useState({
    lot: String(lot?.lot ?? o.consignments.reduce((m, c) => Math.max(m, c.lot), 0) + 1), qty: lot ? String(lot.qty) : '',
    dispatchDate: toIstInput(lot?.dispatchDate ?? null, 'date'), status: lot?.status ?? 'PLANNED', deliveredOn: toIstInput(lot?.deliveredOn ?? null, 'date'),
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  const body = { lot: Number(f.lot), qty: Number(f.qty), status: f.status, dispatchDate: fromIstInput(f.dispatchDate), deliveredOn: fromIstInput(f.deliveredOn) };
  return (
    <Dialog title={lot ? `Lot ${lot.lot}` : 'Add Lot'} onClose={onClose}>
      <div className="form">
        <Field label="Lot no." required type="number" min={1} value={f.lot} onChange={set('lot')} />
        <Field label="Quantity" required type="number" min={1} value={f.qty} onChange={set('qty')} />
        <Field label="Dispatch date" type="date" value={f.dispatchDate} onChange={set('dispatchDate')} />
        <div className="field">
          <label htmlFor="lot-status" className="req">Status</label>
          <select id="lot-status" value={f.status} onChange={(e) => set('status')(e.target.value)}>
            {Object.entries(LOT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {f.status === 'DELIVERED' && <Field label="Delivered on" type="date" value={f.deliveredOn} onChange={set('deliveredOn')} hint="Leave empty for today." />}
      </div>
      {lot && (
        <div className="subcard">
          <h3 className="sub">Challan for this lot</h3>
          <DocUploader tender={o.tender} type="DELIVERY_CHALLAN" endpoint={`/orders/${o.id}/documents`} fields={{ consignmentId: lot.id }} label={`Attach the challan for lot ${lot.lot}`} onDone={reload} />
        </div>
      )}
      <Footer error={error} busy={busy} label={lot ? 'Save lot' : 'Add lot'} disabled={!(Number(f.lot) >= 1) || !(Number(f.qty) >= 1)}
        onClick={async () => {
          const ok = await run(() => (lot ? api(`/orders/${o.id}/consignments/${lot.id}`, { method: 'PATCH', body }) : api(`/orders/${o.id}/consignments`, { body })), lot ? 'Lot saved' : 'Lot added');
          if (ok) onClose();
        }}>
        {lot && <button type="button" className="btn danger" disabled={busy} onClick={async () => { if (await run(() => api(`/orders/${o.id}/consignments/${lot.id}`, { method: 'DELETE' }), 'Lot removed')) onClose(); }}>Remove</button>}
      </Footer>
    </Dialog>
  );
}

// ───────────── Step 13 · extensions and quantity changes ─────────────

function ExtensionsCard({ o, reload }: { o: Order; reload: () => void }) {
  const { can } = useAuth();
  const editable = (o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER') && can('delivery.edit');
  const [edit, setEdit] = useState<Order['extensions'][number] | 'new' | null>(null);
  if (!o.extensions.length && !editable) return null;
  return (
    <div className="subcard">
      <h3 className="sub">Delivery Extensions <span className="hint">· With liquidated damages (LD) if the buyer applies them</span></h3>
      {o.extensions.length > 0 && (
        <div className="tw">
          <table>
            <thead><tr><th>Requested</th><th>New deliver-by</th><th>Status</th><th className="num">LD %</th><th className="num">LD amount</th><th>Note</th>{editable && <th />}</tr></thead>
            <tbody>
              {o.extensions.map((x) => (
                <tr key={x.id}>
                  <td>{fmtDate(x.requestedOn)}</td><td>{fmtDate(x.newDeliverBy)}</td>
                  <td>{x.approved == null ? <span className="pill p-warn">Pending</span> : x.approved ? <span className="pill p-good">Approved</span> : <span className="pill p-bad">Rejected</span>}</td>
                  <td className="num">{x.ldPercent != null ? `${Number(x.ldPercent)}%` : '—'}</td><td className="num">{inr(x.ldAmount)}</td>
                  <td className="wrap muted">{x.note ?? ''}</td>
                  {editable && <td><button type="button" className="btn sm" onClick={() => setEdit(x)}>Edit</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editable && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setEdit('new')}>Add extension request</button>}
      {edit && <ExtensionDialog o={o} ext={edit === 'new' ? null : edit} reload={reload} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ExtensionDialog({ o, ext, reload, onClose }: { o: Order; ext: Order['extensions'][number] | null; reload: () => void; onClose: () => void }) {
  const [f, setF] = useState({
    requestedOn: toIstInput(ext?.requestedOn ?? new Date().toISOString(), 'date'), newDeliverBy: toIstInput(ext?.newDeliverBy ?? null, 'date'),
    approved: ext?.approved == null ? '' : ext.approved ? 'yes' : 'no', ldPercent: ext?.ldPercent != null ? String(Number(ext.ldPercent)) : '', note: ext?.note ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  return (
    <Dialog title={ext ? 'Delivery Extension' : 'Add Extension Request'} onClose={onClose}>
      <div className="form">
        <Field label="Requested on" required type="date" value={f.requestedOn} onChange={set('requestedOn')} />
        <Field label="New deliver-by" required type="date" value={f.newDeliverBy} onChange={set('newDeliverBy')} hint="Once approved, deliver-by and dispatch-by move to this date." />
        <div className="field">
          <label htmlFor="ext-ok">Buyer&apos;s answer</label>
          <select id="ext-ok" value={f.approved} onChange={(e) => set('approved')(e.target.value)}>
            <option value="">Pending</option><option value="yes">Approved</option><option value="no">Rejected</option>
          </select>
        </div>
        <Field label="LD %" type="number" min={0} max={100} value={f.ldPercent} onChange={set('ldPercent')} hint={o.orderValue && Number(f.ldPercent) > 0 ? `≈ ${inr(Math.round(Number(o.orderValue) * Number(f.ldPercent)) / 100)} of the order value` : 'Liquidated damages, if any'} />
        <Field label="Note" full value={f.note} onChange={set('note')} maxLength={1000} />
      </div>
      <Footer error={error} busy={busy} label="Save" disabled={!f.requestedOn || !f.newDeliverBy}
        onClick={async () => {
          const body = { requestedOn: fromIstInput(f.requestedOn), newDeliverBy: fromIstInput(f.newDeliverBy), approved: f.approved === '' ? undefined : f.approved === 'yes', ldPercent: f.ldPercent === '' ? undefined : Number(f.ldPercent), note: f.note.trim() || undefined };
          const ok = await run(() => (ext ? api(`/orders/${o.id}/extensions/${ext.id}`, { method: 'PATCH', body }) : api(`/orders/${o.id}/extensions`, { body })), 'Extension saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

function QuantityCard({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const editable = ['SUPPLY_ORDER', 'DELIVERY', 'ATP'].includes(o.stage) && can('supply_orders.edit');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ changedOn: toIstInput(new Date().toISOString(), 'date'), qtyAfter: '', newDeliverBy: '' });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(() => { setOpen(false); reload(); });
  const letters = o.documents.filter((d) => d.type === 'BUYER_LETTER');
  if (!o.quantityChanges.length && !editable) return null;
  const before = o.quantity ?? o.tender.quantity;
  return (
    <div className="subcard">
      <h3 className="sub">Quantity Changes <span className="hint">· The buyer can increase or decrease within the contract&apos;s limit; order value, ePBG and deliverables follow</span></h3>
      {o.quantityChanges.length > 0 && (
        <div className="tw">
          <table>
            <thead><tr><th>Changed on</th><th className="num">Before</th><th className="num">After</th><th>New deliver-by</th></tr></thead>
            <tbody>{o.quantityChanges.map((q) => <tr key={q.id}><td>{fmtDate(q.changedOn)}</td><td className="num">{q.qtyBefore}</td><td className="num">{q.qtyAfter}</td><td>{q.newDeliverBy ? fmtDate(q.newDeliverBy) : '—'}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {editable && !open && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>Record quantity change</button>}
      {editable && open && (
        <div style={{ marginTop: 10 }}>
          <p className="hint" style={{ marginTop: 0 }}>Attach the buyer&apos;s letter first, then save the change.</p>
          <DocList tender={o.tender} docs={letters} canRemove onRemove={removeDoc} onChanged={reload} empty="No letter attached" />
          <div style={{ margin: '8px 0 12px' }}><DocUploader tender={o.tender} type="BUYER_LETTER" endpoint={`/orders/${o.id}/documents`} label="Attach the buyer's letter" onDone={reload} /></div>
          <div className="form">
            <Field label="Changed on" required type="date" value={f.changedOn} onChange={set('changedOn')} />
            <Field label="New quantity" required type="number" min={1} value={f.qtyAfter} onChange={set('qtyAfter')} hint={before ? `Now ${before}` : 'Set the order quantity first (Edit order)'} />
            <Field label="New deliver-by" type="date" value={f.newDeliverBy} onChange={set('newDeliverBy')} hint="If the buyer gave one" />
          </div>
          <Footer error={error} busy={busy} label="Save quantity change" disabled={!f.changedOn || !(Number(f.qtyAfter) >= 1) || Number(f.qtyAfter) === before}
            onClick={() => run(() => api(`/orders/${o.id}/quantity-changes`, { body: { changedOn: fromIstInput(f.changedOn), qtyAfter: Number(f.qtyAfter), newDeliverBy: fromIstInput(f.newDeliverBy) } }), 'Quantity changed')}>
            <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
          </Footer>
        </div>
      )}
    </div>
  );
}

function ConfirmOrder({ o, reload }: { o: Order; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    setError('');
    try { await api(`/orders/${o.id}/confirm`, { method: 'POST' }); announceSaved('Supply order confirmed'); reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <>
      <p className="hint">This order came from the old screens. Check its details, attach the order PDF, then confirm.</p>
      {error && <div className="alert bad">{error}</div>}
      <button type="button" className="btn pri" disabled={busy} onClick={go}>{busy && <span className="spin" />} Confirm supply order</button>
    </>
  );
}

// ───────────── Step 13 · Delivery ─────────────

function DeliverySection({ o, reload, removeDoc, canva, erpOn }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void>; canva: string | null; erpOn: boolean }) {
  const { can } = useAuth();
  const open = o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER';
  const editable = open && can('delivery.edit');
  const [lines, setLines] = useState<DeliveryLine[]>(o.delivery?.lines ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bom, setBom] = useState(false);
  useEffect(() => setLines(o.delivery?.lines ?? []), [o.delivery]);
  const dirty = JSON.stringify(lines.map((l) => [l.section, l.item, l.orderedQty, l.deliveredQty])) !== JSON.stringify((o.delivery?.lines ?? []).map((l) => [l.section, l.item, l.orderedQty, l.deliveredQty]));
  const totals = lines.reduce((s, l) => ({ ordered: s.ordered + l.orderedQty, delivered: s.delivered + (l.deliveredQty ?? 0) }), { ordered: 0, delivered: 0 });

  async function run(fn: () => Promise<unknown>, msg = 'Saved') {
    setBusy(true);
    setError('');
    try { await fn(); announceSaved(msg); reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const checklist: { type: TenderDocument['type']; label: string; extra?: React.ReactNode }[] = [
    ...(o.consignments.length ? [] : [{ type: 'DELIVERY_CHALLAN' as const, label: 'Delivery challan' }]),
    { type: 'ACCEPTANCE_LETTER', label: 'Acceptance letter', extra: canva ? <a className="btn sm" href={canva} target="_blank" rel="noreferrer">Open format in Canva <IconExternalLink size={13} /></a> : null },
    { type: 'TRAINING_SHEET', label: 'Training attendance sheet' },
  ];

  return (
    <div className={`card stepcard ${open && o.stage === 'DELIVERY' ? 'now' : o.delivery?.doneAt ? 'done' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 13 · Sales</div><h2 style={{ margin: '2px 0 0' }}>Delivery Documents and Deliverables</h2></div>
        {o.delivery?.doneAt ? <span className="pill p-good">Delivered {fmtDate(o.delivery.doneAt)}</span> : <span className="pill p-info">{open ? 'Now' : 'Locked'}</span>}
      </div>

      <h3 className="sub">Documents</h3>
      <div className="checklist">
        {checklist.map((c) => {
          const list = o.documents.filter((d) => d.type === c.type);
          return (
            <div key={c.type} className={`check ${list.length ? 'ok' : ''}`}>
              <div className="check-h"><span className="tick">{list.length ? <IconCheck size={14} stroke={3} /> : ''}</span><b>{c.label}</b>{c.extra}</div>
              {list.length > 0 && <DocList tender={o.tender} docs={list} canRemove={editable} onRemove={removeDoc} onChanged={reload} />}
              {editable && <DocUploader tender={o.tender} type={c.type} endpoint={`/orders/${o.id}/documents`} label={`Attach the ${c.label.toLowerCase()}`} onDone={reload} />}
            </div>
          );
        })}
      </div>

      <h3 className="sub" style={{ marginTop: 18 }}>
        Total deliverables {lines.length > 0 && <span className="hint">· {totals.delivered} of {totals.ordered} delivered</span>}
      </h3>
      {editable ? (
        <>
          <LinesEditor lines={lines} onChange={setLines} delivered />
          <div className="row" style={{ marginTop: 10 }}>
            {erpOn && can('supply_orders.edit') && <button type="button" className="btn sm" onClick={() => setBom(true)}>Fill from an ERPNext BOM</button>}
            <button type="button" className="btn sm" disabled={!lines.length} onClick={() => setLines(lines.map((l) => ({ ...l, deliveredQty: l.orderedQty })))}>All delivered as ordered</button>
            <button type="button" className="btn pri sm" disabled={busy || !dirty || lines.some((l) => !l.section.trim() || !l.item.trim())}
              onClick={() => run(() => api(`/orders/${o.id}/lines`, { method: 'PUT', body: { lines } }), 'Quantities saved')}>{busy && <span className="spin" />} Save quantities</button>
          </div>
        </>
      ) : lines.length ? (
        <div className="tw">
          <table>
            <thead><tr><th>Section</th><th>Item</th><th className="num">Ordered</th><th className="num">Delivered</th></tr></thead>
            <tbody>{lines.map((l, i) => <tr key={i}><td>{l.section}</td><td className="wrap">{l.item}</td><td className="num">{l.orderedQty}</td><td className="num">{l.deliveredQty ?? '—'}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <p className="muted">No deliverables entered yet.</p>}

      {error && <div className="alert bad" style={{ marginTop: 12 }}>{error}</div>}
      {o.stage === 'DELIVERY' && can('delivery.edit') && (
        <div className="row end" style={{ justifyContent: 'space-between' }}>
          <span className="hint">{o.deliveryMissing.length ? `Still needed: ${o.deliveryMissing.join(', ')}${dirty ? ' (save the quantities first)' : ''}.` : dirty ? 'Save the quantities first.' : 'Everything is in.'}</span>
          <button type="button" className="btn pri" disabled={busy || dirty || o.deliveryMissing.length > 0} onClick={() => run(() => api(`/orders/${o.id}/delivery-done`, { method: 'POST' }), 'Delivery marked done')}>
            <IconCheck className="i" stroke={2} /> Mark delivery done
          </button>
        </div>
      )}
      {bom && <BomDialog orderId={o.id} onClose={() => setBom(false)} onDone={() => { setBom(false); reload(); }} />}
    </div>
  );
}

function BomDialog({ orderId, onClose, onDone }: { orderId: string; onClose: () => void; onDone: () => void }) {
  const [hits, setHits] = useState<{ name: string; itemName: string | null }[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    const t = setTimeout(() => api<{ name: string; itemName: string | null }[]>(`/integrations/erp/boms?q=${encodeURIComponent(q)}`).then(setHits).catch((e) => setError((e as Error).message)), 300);
    return () => clearTimeout(t);
  }, [q]);
  async function use(name: string) {
    setBusy(name);
    setError('');
    try { await api(`/orders/${orderId}/bom`, { body: { erpBomName: name } }); onDone(); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }
  return (
    <Dialog title="Fill deliverables from ERPNext" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>Replaces the ordered quantities with the BOM’s; delivered quantities already entered for the same items are kept.</p>
      <div className="field"><input type="search" placeholder="Search Deliverables BOMs" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search BOMs" /></div>
      {error && <div className="alert bad" style={{ marginTop: 8 }}>{error}</div>}
      <ul className="list">
        {(hits ?? []).map((h) => (
          <li key={h.name}><div className="grow"><b className="mono">{h.name}</b><span>{h.itemName ?? ''}</span></div>
            <button type="button" className="btn sm" disabled={!!busy} onClick={() => use(h.name)}>{busy === h.name && <span className="spin" />} Use</button></li>
        ))}
        {hits && !hits.length && <li className="muted">No Deliverables BOMs found</li>}
      </ul>
    </Dialog>
  );
}

// ───────────── Step 14 · ATP ─────────────

/** Names ↔ employee ids for the pickers (the ATP keeps names, so people without a login fit too). */
function split(names: string[], people: Employee[]) {
  const byName = new Map(people.map((p) => [p.name, p.id]));
  return { ids: names.filter((n) => byName.has(n)).map((n) => byName.get(n)!), others: names.filter((n) => !byName.has(n)) };
}

function AtpSection({ o, reload, removeDoc, google }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void>; google: 'sent' | 'error' | 'pending' | null }) {
  const { can } = useAuth();
  const employees = useEmployees();
  const tech = ofRole(employees, 'Tech');
  const sales = ofRole(employees, 'Sales');
  const a = o.atp;
  const open = o.stage === 'ATP';
  const editable = open && can('atp.edit');
  const [when, setWhen] = useState(toIstInput(a?.at ?? null, 'datetime-local'));
  const [place, setPlace] = useState(a?.location ?? '');
  const [techIds, setTechIds] = useState<string[]>([]);
  const [techOthers, setTechOthers] = useState<string[]>([]);
  const [salesIds, setSalesIds] = useState<string[]>([]);
  const [salesOthers, setSalesOthers] = useState<string[]>([]);
  const [tested, setTested] = useState(a?.dronesTested != null ? String(a.dronesTested) : '');
  const [passed, setPassed] = useState(a?.dronesPassed != null ? String(a.dronesPassed) : '');
  const [failure, setFailure] = useState(a?.failureNote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!employees.length) return;
    const t = split(a?.techTeam ?? [], employees); setTechIds(t.ids); setTechOthers(t.others);
    const s = split(a?.salesTeam ?? [], employees); setSalesIds(s.ids); setSalesOthers(s.others);
  }, [employees, a]);
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? '';
  const countsErr = tested !== '' && passed !== '' && Number(passed) > Number(tested) ? 'Drones passed can’t be more than drones tested' : '';
  const someFailed = tested !== '' && passed !== '' && Number(passed) < Number(tested);

  async function save() {
    setBusy(true);
    setError('');
    try {
      const r = await sendOrKeep({
        orderId: o.id, label: 'ATP details', path: `/orders/${o.id}/atp`, method: 'PUT',
        json: {
          at: fromIstInput(when), location: place.trim(),
          techTeam: [...techIds.map(nameOf), ...techOthers], salesTeam: [...salesIds.map(nameOf), ...salesOthers],
          dronesTested: tested === '' ? undefined : Number(tested), dronesPassed: passed === '' ? undefined : Number(passed),
          failureNote: someFailed ? failure.trim() : undefined,
        },
      });
      if (r === 'sent') { announceSaved('ATP saved'); reload(); } else announceSaved('ATP kept on this phone; it is sent when online');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`card stepcard ${open ? 'now' : a?.completedAt ? 'done' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 14 · Tech + Sales</div><h2 style={{ margin: '2px 0 0' }}>ATP</h2></div>
        <div className="row">
          {google === 'sent' && <span className="tag good">In Google Calendar</span>}
          {google === 'error' && <span className="tag bad">Google Calendar: not sent</span>}
          {a?.completedAt ? <span className="pill p-good">Completed {fmtDate(a.completedAt)}</span> : <span className="pill p-info">{open ? 'Now' : 'Locked'}</span>}
        </div>
      </div>
      {can('atp.edit') && <OfflineStrip orderId={o.id} reload={reload} />}
      {!open && !a?.at && <p className="muted" style={{ margin: 0 }}>Opens once the delivery is done.</p>}
      {editable ? (
        <>
          <div className="form">
            <Field label="ATP date and time" required type="datetime-local" value={when} onChange={setWhen} />
            <Field label="Place" required value={place} onChange={setPlace} error={placeError(place)} maxLength={200} />
            <PeoplePicker label="Tech team" options={tech} value={techIds} onChange={setTechIds} allowOthers others={techOthers} onOthersChange={setTechOthers}
              placeholder="Type a name and press Enter, or pick from Tech" emptyText="Type a name and press Enter" />
            <PeoplePicker label="Sales team" options={sales} value={salesIds} onChange={setSalesIds} allowOthers others={salesOthers} onOthersChange={setSalesOthers}
              placeholder="Type a name and press Enter, or pick from Sales" emptyText="Type a name and press Enter" />
            <Field label="Drones tested" type="number" inputMode="numeric" min={0} value={tested} onChange={setTested} error={rangeError(tested, 0, 1_000_000)} hint="After the ATP" />
            <Field label="Drones passed" type="number" inputMode="numeric" min={0} value={passed} onChange={setPassed} error={countsErr || rangeError(passed, 0, 1_000_000)} />
            {someFailed && <Field label="What failed" full textarea required value={failure} onChange={setFailure} maxLength={2000}
              hint={`${Number(tested) - Number(passed)} not passed: which drones, what went wrong, what happens next`} />}
          </div>
          <Footer error={error} busy={busy} label="Save ATP" note={a?.at ? undefined : 'The group gets a calendar invite when the Google Calendar sync is on.'}
            disabled={!when || !place.trim() || !!placeError(place) || !!countsErr || (someFailed && !failure.trim()) || techIds.length + techOthers.length + salesIds.length + salesOthers.length === 0}
            onClick={save} />
        </>
      ) : a?.at ? (
        <dl className="facts">
          <Fact t="Date and time" v={fmtDateTime(a.at)} />
          <Fact t="Place" v={a.location} />
          <Fact t="Tech team" v={a.techTeam.join(', ')} />
          <Fact t="Sales team" v={a.salesTeam.join(', ')} />
          <Fact t="Drones tested · passed" v={a.dronesTested != null ? `${a.dronesTested} · ${a.dronesPassed ?? '—'}` : null} />
          {a.failureNote && <Fact t="What failed" v={a.failureNote} />}
        </dl>
      ) : null}

      {(open || o.documents.some((d) => d.type === 'ATP_CERTIFICATE' || d.type === 'ATP_PHOTO')) && (
        <AtpFiles o={o} editable={editable} canPhoto={(open || o.stage === 'COMPLETED') && can('atp.edit')} reload={reload} removeDoc={removeDoc} />
      )}
      {a && (a.techTeam.length + a.salesTeam.length > 0) && (
        <EntryPassTable supplyOrderId={o.id} people={[...a.techTeam.map((n) => ({ n, side: 'Tech' })), ...a.salesTeam.map((n) => ({ n, side: 'Sales' }))].map(({ n, side }) => ({
          name: n, side, userId: o.entryPass?.[n]?.userId ?? null, status: o.entryPass?.[n]?.status ?? 'UNKNOWN',
        }))} />
      )}
      {a?.completedAt && <PerfCert o={o} reload={reload} removeDoc={removeDoc} />}
    </div>
  );
}

/** After the ATP: ask the buyer for the performance certificate and attach it when it comes. */
function PerfCert({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const editable = can('atp.edit');
  const files = o.documents.filter((d) => d.type === 'PERFORMANCE_CERTIFICATE');
  const { busy, error, run } = useRun(reload);
  return (
    <div className="subcard">
      <h3 className="sub">Performance certificate <span className="hint">· Needed for future bids (past performance)</span></h3>
      <p style={{ margin: '0 0 8px' }}>
        {files.length ? <span className="pill p-good">Received</span> : o.atp?.perfCertRequestedOn ? <span className="pill p-warn">Asked on {fmtDate(o.atp.perfCertRequestedOn)}</span> : <span className="pill p-mute">Not asked yet</span>}
      </p>
      <DocList tender={o.tender} docs={files} canRemove={editable} onRemove={removeDoc} onChanged={reload} empty="Not attached yet" />
      {error && <div className="alert bad" style={{ marginTop: 8 }}>{error}</div>}
      {editable && (
        <div className="row" style={{ marginTop: 10, alignItems: 'flex-start' }}>
          {!o.atp?.perfCertRequestedOn && !files.length && <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => api(`/orders/${o.id}/perf-cert-requested`, { method: 'POST' }), 'Marked as asked')}>Mark as asked from the buyer</button>}
          <div className="grow"><DocUploader tender={o.tender} type="PERFORMANCE_CERTIFICATE" endpoint={`/orders/${o.id}/documents`} label="Attach the performance certificate" onDone={reload} /></div>
        </div>
      )}
    </div>
  );
}

// ───────────── Step 15 · CRAC and invoice (Accounts) ─────────────

function InvoiceSection({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const open = o.stage === 'COMPLETED';
  const editable = (open || o.stage === 'INVOICED') && can('payment.edit');
  const inv = o.invoice;
  const [f, setF] = useState({
    cracDate: toIstInput(inv?.cracDate ?? null, 'date'), invoiceNo: inv?.invoiceNo ?? '', invoiceDate: toIstInput(inv?.invoiceDate ?? null, 'date'),
    expectedPaymentOn: toIstInput(inv?.expectedPaymentOn ?? null, 'date'),
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  const files = o.documents.filter((d) => d.type === 'INVOICE_DOCUMENT');
  return (
    <div className={`stepcard ${open ? 'now' : inv ? 'done' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 15 · Accounts</div><h2 style={{ margin: '2px 0 0' }}>CRAC and Invoice</h2></div>
        {inv ? <span className="pill p-good">Invoiced {fmtDate(inv.invoiceDate)}</span> : <span className="pill p-info">{open ? 'Now' : 'Locked'}</span>}
      </div>
      {!open && !inv && <p className="muted" style={{ margin: 0 }}>Opens once the order is completed (ATP certificate attached).</p>}
      {open && editable ? (
        <>
          {o.cracDue && <p className="hint" style={{ marginTop: 0 }}>The buyer usually issues the CRAC (consignee receipt and acceptance) within 60 days of completion: by {fmtDate(o.cracDue)}.</p>}
          <div className="form">
            <Field label="CRAC date" type="date" value={f.cracDate} onChange={set('cracDate')} hint="Leave empty for 60 days after completion." />
            <Field label="Invoice no." required value={f.invoiceNo} onChange={set('invoiceNo')} maxLength={60} />
            <Field label="Invoice date" required type="date" value={f.invoiceDate} onChange={set('invoiceDate')} />
            <Field label="Payment expected on" type="date" value={f.expectedPaymentOn} onChange={set('expectedPaymentOn')} hint="You get a reminder that day." />
          </div>
          <div className="subcard">
            <h3 className="sub">Invoice PDF</h3>
            <DocList tender={o.tender} docs={files} canRemove onRemove={removeDoc} onChanged={reload} empty="Not attached yet" />
            <div style={{ marginTop: 10 }}><DocUploader tender={o.tender} type="INVOICE_DOCUMENT" endpoint={`/orders/${o.id}/documents`} label="Attach the invoice" onDone={reload} /></div>
          </div>
          <Footer error={error} busy={busy} label="Save CRAC and invoice" disabled={!f.invoiceNo.trim() || !f.invoiceDate}
            onClick={() => run(() => api(`/orders/${o.id}/invoice`, { method: 'PUT', body: { cracDate: fromIstInput(f.cracDate), invoiceNo: f.invoiceNo.trim(), invoiceDate: fromIstInput(f.invoiceDate), expectedPaymentOn: fromIstInput(f.expectedPaymentOn) } }), 'Invoice saved')} />
        </>
      ) : inv ? (
        <>
          <dl className="facts">
            <Fact t="CRAC date" v={inv.cracDate ? fmtDate(inv.cracDate) : null} />
            <Fact t="Invoice no." v={inv.invoiceNo ? <span className="mono">{inv.invoiceNo}</span> : null} />
            <Fact t="Invoice date" v={fmtDate(inv.invoiceDate)} />
            <Fact t="Payment expected" v={inv.expectedPaymentOn ? fmtDate(inv.expectedPaymentOn) : null} />
          </dl>
          {files.length > 0 && <div style={{ marginTop: 12 }}><DocList tender={o.tender} docs={files} canRemove={editable} onRemove={removeDoc} onChanged={reload} /></div>}
          {editable && <div style={{ marginTop: 10 }}><DocUploader tender={o.tender} type="INVOICE_DOCUMENT" endpoint={`/orders/${o.id}/documents`} label="Attach the invoice" onDone={reload} /></div>}
        </>
      ) : null}
    </div>
  );
}

// ───────────── Step 16 · Payment (with deductions) ─────────────

const DED_LABEL = { TDS: 'TDS', LD: 'Liquidated damages', OTHER: 'Other' } as const;

function PaymentSection({ o, reload }: { o: Order; reload: () => void }) {
  const { can } = useAuth();
  const ldTotal = o.extensions.filter((x) => x.approved && x.ldAmount).reduce((s, x) => s + Number(x.ldAmount), 0);
  const [on, setOn] = useState('');
  const [expected, setExpected] = useState(o.orderValue ?? '');
  const [amount, setAmount] = useState('');
  const [ref, setRef] = useState('');
  const [deds, setDeds] = useState<{ type: keyof typeof DED_LABEL; amount: string; note: string }[]>(ldTotal ? [{ type: 'LD', amount: String(ldTotal), note: '' }] : []);
  const { busy, error, run } = useRun(reload);
  const open = o.stage === 'INVOICED';
  const refErr = ref && !/^[A-Za-z0-9/-]{6,40}$/.test(ref.trim()) ? 'Bank reference (UTR): 6 to 40 letters and digits' : '';
  const due = (Number(expected) || 0) - deds.reduce((s, d) => s + (Number(d.amount) || 0), 0);
  const diff = amount ? Number(amount) - due : 0;
  const p = o.payment;
  return (
    <div className={`stepcard ${open ? 'now' : p ? 'done' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 16 · Accounts</div><h2 style={{ margin: '2px 0 0' }}>Payment Received</h2></div>
        {p ? <span className="pill p-good">Paid {fmtDate(p.receivedOn)}</span> : <span className="pill p-info">{open ? 'Now' : 'Locked'}</span>}
      </div>
      {p ? (
        <>
          <dl className="facts">
            <Fact t="Date received in the bank" v={fmtDate(p.receivedOn)} />
            {p.amountExpected && <Fact t="Invoice amount" v={inr(p.amountExpected)} />}
            {p.amount && <Fact t="Amount received" v={inr(p.amount)} />}
            {p.bankRef && <Fact t="Bank reference (UTR)" v={<span className="mono">{p.bankRef}</span>} />}
            {p.recordedBy && <Fact t="Recorded by" v={p.recordedBy.name} />}
          </dl>
          {!!p.deductions?.length && (
            <div className="tw" style={{ marginTop: 12 }}>
              <table>
                <thead><tr><th>Deduction</th><th className="num">Amount</th><th>Note</th></tr></thead>
                <tbody>{p.deductions.map((d, i) => <tr key={i}><td>{DED_LABEL[d.type as keyof typeof DED_LABEL] ?? d.type}</td><td className="num">{inr(d.amount)}</td><td className="muted">{d.note ?? ''}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {p.check && !p.check.matches && <div className="alert warn" style={{ marginTop: 12 }}>Received {inr(p.amount)} but {inr(p.check.due)} was due after deductions: a difference of {inr(p.check.diff)}.</div>}
        </>
      ) : open && can('payment.edit') ? (
        <>
          <div className="form">
            <Field label="Invoice amount (₹)" type="number" min={1} value={expected} onChange={setExpected} error={expected ? amountError(expected) : ''} hint={o.orderValue ? `Order value ${inr(o.orderValue)}` : undefined} />
            <Field label="Date the money reached the bank" required type="date" value={on} onChange={setOn} />
            <Field label="Amount received (₹)" required type="number" inputMode="numeric" min={1} value={amount} onChange={setAmount} error={amount ? amountError(amount) : ''} />
            <Field label="Bank reference (UTR)" required value={ref} onChange={setRef} error={refErr} maxLength={40} />
          </div>
          <h3 className="sub" style={{ marginTop: 16 }}>Deductions</h3>
          {deds.length > 0 && (
            <div className="tw" style={{ margin: '0 0 8px' }}>
              <table>
                <thead><tr><th style={{ width: 200 }}>Type</th><th style={{ width: 180 }}>Amount (₹)</th><th>Note</th><th style={{ width: 48 }} /></tr></thead>
                <tbody>
                  {deds.map((d, i) => (
                    <tr key={i}>
                      <td><select className="cin" aria-label={`Deduction ${i + 1} type`} value={d.type} onChange={(e) => setDeds(deds.map((x, j) => (j === i ? { ...x, type: e.target.value as typeof d.type } : x)))}>
                        {Object.entries(DED_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
                      <td><input className="cin" type="number" min={0} aria-label={`Deduction ${i + 1} amount`} value={d.amount} onChange={(e) => setDeds(deds.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} /></td>
                      <td><input className="cin" aria-label={`Deduction ${i + 1} note`} maxLength={200} value={d.note} onChange={(e) => setDeds(deds.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} /></td>
                      <td><button type="button" className="btn ghost sm" aria-label={`Remove deduction ${i + 1}`} onClick={() => setDeds(deds.filter((_, j) => j !== i))}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button type="button" className="btn sm" onClick={() => setDeds([...deds, { type: 'TDS', amount: '', note: '' }])}>Add deduction</button>
          {expected && amount && Math.abs(diff) >= 1 && <div className="alert warn" style={{ marginTop: 12 }}>Due after deductions: {inr(Math.round(due * 100) / 100)}. The amount received differs by {inr(Math.round(diff * 100) / 100)}; Admin and the owner are told when you save.</div>}
          <Footer error={error} busy={busy} label="Record payment" disabled={!on || !amount || !!amountError(amount) || !ref.trim() || !!refErr || deds.some((d) => d.amount === '' || Number(d.amount) < 0)}
            onClick={() => run(() => api(`/orders/${o.id}/payment`, {
              body: {
                receivedOn: fromIstInput(on), amount: Number(amount), bankRef: ref.trim(), amountExpected: expected ? Number(expected) : undefined,
                deductions: deds.map((d) => ({ type: d.type, amount: Number(d.amount), note: d.note.trim() || undefined })),
              },
            }), 'Payment recorded')} />
        </>
      ) : <p className="muted" style={{ margin: 0 }}>{open ? 'Waiting for Accounts.' : 'Opens once the invoice is raised (step 15).'}</p>}
    </div>
  );
}

// ───────────── Edit order details ─────────────

function EditOrder({ o, transit, onClose, onSaved }: { o: Order; transit: (city: string, state: string) => number | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ orderNo: o.orderNo ?? '', orderDate: toIstInput(o.orderDate, 'date'), days: String(o.daysToDeliver), city: o.deliveryCity ?? '', state: o.deliveryState ?? '', gem: o.gemContractNo ?? '', value: o.orderValue ?? '', warranty: o.warrantyMonths != null ? String(o.warrantyMonths) : '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const date = fromIstInput(f.orderDate);
  const by = date && Number(f.days) > 0 ? addDaysIst(date, Number(f.days)) : null;
  const t = transit(f.city, f.state);
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api(`/orders/${o.id}`, { method: 'PATCH', body: { orderNo: f.orderNo.trim(), orderDate: date, daysToDeliver: Number(f.days), deliveryCity: f.city.trim() || undefined, deliveryState: f.state.trim() || undefined, gemContractNo: f.gem.trim(), orderValue: Number(f.value) > 0 ? Number(f.value) : undefined, warrantyMonths: f.warranty === '' ? undefined : Number(f.warranty) } });
      announceSaved('Order details saved');
      onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog title="Edit supply order" onClose={onClose}>
      <div className="form">
        <Field label="Order number" required value={f.orderNo} onChange={set('orderNo')} maxLength={100} />
        <Field label="Order date" required type="date" value={f.orderDate} onChange={set('orderDate')} />
        <Field label="Days to deliver" required type="number" min={1} value={f.days} onChange={set('days')} error={rangeError(f.days, 1, 3650)} />
        <div className="field"><label>Deliver by</label><div className="calc">{by ? fmtDate(by) : '—'}{by && t != null && <span className="hint"> · dispatch by {fmtDate(addDaysIst(by, -t))}</span>}</div></div>
        <Field label="Delivery city" value={f.city} onChange={set('city')} error={placeError(f.city)} />
        <Field label="Delivery state" value={f.state} onChange={set('state')} error={placeError(f.state)} />
        <Field label="GeM contract no." value={f.gem} onChange={set('gem')} maxLength={100} />
        <Field label="Order value (₹)" type="number" min={1} value={f.value} onChange={set('value')} />
        <Field label="Warranty (months)" type="number" min={0} max={120} value={f.warranty} onChange={set('warranty')} />
      </div>
      {error && <div className="alert bad" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || !f.orderNo.trim() || !date || !(Number(f.days) > 0)} onClick={save}>{busy && <span className="spin" />} Save</button>
      </div>
    </Dialog>
  );
}

