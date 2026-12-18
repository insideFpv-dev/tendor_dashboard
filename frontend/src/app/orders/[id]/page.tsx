'use client';

import { IconCheck, IconExternalLink, IconPencil, IconPlus, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LinesEditor } from '@/components/AddOrder';
import { Activity } from '@/components/Activity';
import { AtpFiles, OfflineStrip, sendOrKeep } from '@/components/AtpOnSite';
import { DocActions, DocList, DocUploader } from '@/components/Documents';
import { PeoplePicker } from '@/components/PeoplePicker';
import { EntryPassTable } from '@/components/TenderExtras';
import { setCrumb } from '@/components/TopBar';
import { announceSaved, Arr, Dialog, Fact, Field, Footer, ofRole, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIntegrations, transitFor } from '@/lib/integrations';
import { addDaysIst, addMonthsIst, fmtDate, fmtDateTime, fromIstInput, toIstInput } from '@/lib/ist';
import { amountError, placeError, rangeError } from '@/lib/rules';
import { inr, type DeliveryLine, type Employee, type Order, type PaymentRec, type TenderDocument, orderDefaults } from '@/lib/types';

/**
 * One supply order (steps 11–16), laid out like the v7 prototype: title and status line, one row of
 * facts, stage tabs (green once done), and per tab tables with a dialog for each change.
 */
type OTab = 'details' | 'epbg' | 'delivery' | 'atp' | 'invoice' | 'payment' | 'warranty';
const OTAB_OF_STAGE: Record<string, OTab> = { SUPPLY_ORDER: 'details', DELIVERY: 'delivery', ATP: 'atp', COMPLETED: 'invoice', INVOICED: 'payment', PAYMENT_RECEIVED: 'warranty' };
const TAB_ALIAS: Record<string, OTab> = { details: 'details', epbg: 'epbg', delivery: 'delivery', atp: 'atp', invoice: 'invoice', crac: 'invoice', payment: 'payment', warranty: 'warranty' };
const DAY = 86_400_000;

const Dot = ({ ok }: { ok: boolean }) => <span className={`so-st ${ok ? 'ok' : 'wait'}`}><i />{ok ? 'Attached' : 'Pending'}</span>;
const Status = ({ ok, text }: { ok: boolean | null; text: string }) => <span className={`so-st ${ok == null ? 'wait' : ok ? 'ok' : 'bad'}`}><i />{text}</span>;

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const router = useRouter();
  const { data: raw, error, reload } = useLoad<Order>(`/orders/${id}`);
  const o = orderDefaults(raw);
  const info = useIntegrations();
  const [editing, setEditing] = useState(false);
  const search = useSearchParams();
  const [tab, setTab] = useState<OTab | null>(TAB_ALIAS[search.get('tab') ?? ''] ?? null);
  useEffect(() => { if (o) setCrumb(o.orderNo ?? 'New Order'); }, [o?.orderNo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!o) return <div className="muted"><span className="spin" /> Loading Order…</div>;

  const removeDoc = async (d: TenderDocument) => { await api(`/orders/${o.id}/documents/${d.id}`, { method: 'DELETE' }); };
  const atpEvent = o.calendarEvents.find((e) => e.kind === 'ATP');
  const early = o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY';
  const invoiced = o.stage === 'INVOICED' || o.stage === 'PAYMENT_RECEIVED';
  const warrantyOver = !!o.warrantyEndsOn && new Date(o.warrantyEndsOn) < new Date();
  const tabs: { id: OTab; label: string; show: boolean; done: boolean }[] = [
    { id: 'details', label: 'Supply Order', show: true, done: o.stage !== 'SUPPLY_ORDER' },
    { id: 'epbg', label: 'ePBG', show: can('epbg.view'), done: !!o.epbg && o.documents.some((d) => d.type === 'EPBG_DOCUMENT') },
    { id: 'delivery', label: 'Delivery', show: can('delivery.view'), done: !!o.delivery?.doneAt },
    { id: 'atp', label: 'ATP', show: can('atp.view'), done: !!o.atp?.completedAt },
    { id: 'invoice', label: 'CRAC & Invoice', show: can('payment.view'), done: invoiced && !!o.cracOn && o.documents.some((d) => d.type === 'CRAC_CERTIFICATE') && o.documents.some((d) => d.type === 'INVOICE_DOCUMENT') },
    { id: 'payment', label: 'Payment Received', show: can('payment.view'), done: o.stage === 'PAYMENT_RECEIVED' || !!o.settlement?.settled },
    { id: 'warranty', label: 'Warranty', show: true, done: warrantyOver && !!o.atp?.perfCertReceivedOn && o.documents.some((d) => d.type === 'PERFORMANCE_CERTIFICATE') },
  ];
  const shown = tabs.filter((x) => x.show);
  const fallback = OTAB_OF_STAGE[o.stage] ?? 'details';
  const active: OTab = tab ?? (shown.some((x) => x.id === fallback) ? fallback : 'details');
  function choose(t: OTab) {
    setTab(t);
    router.replace(`/orders/${o!.id}?tab=${t}`, { scroll: false });
  }
  const lots = o.consignments.length;
  const lotNow = o.consignments.find((c) => c.status !== 'DELIVERED');
  const extended = o.extensions.some((x) => x.approved);
  const lateDays = early ? Math.floor((Date.now() - new Date(o.deliverBy).getTime()) / DAY) : 0;
  const statusText = `${o.stageLabel}${o.stage === 'DELIVERY' && lots > 1 && lotNow ? ` · lot ${lotNow.lot} of ${lots}` : ''}`;
  const statusOk = o.stage === 'PAYMENT_RECEIVED' || (!early && o.stage !== 'INVOICED');
  const orderDocs = o.documents.filter((d) => d.type === 'ORDER_DOCUMENT' || d.type === 'BUYER_LETTER');

  return (
    <div className="bp so">
      <div className="bp-eyebrow">Supply Order</div>
      <div className="bp-head">
        <h1>{o.tender.customerName ?? `${o.tender.itemCategory} × ${o.quantity ?? o.tender.quantity ?? '—'}`}</h1>
        <div className="row">
          {early && can('supply_orders.edit') && <button type="button" className="btn" onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> Edit Order</button>}
          <button type="button" className="btn" onClick={() => choose('details')}>View Order<Arr up /></button>
        </div>
      </div>
      <div className="bp-sub">
        <span className="so-tag"><span className={`so-dot ${statusOk ? 'ok' : 'wait'}`} />{statusText}</span>
        <span className="mono">{o.orderNo ?? 'New Order'}</span>
      </div>

      <div className="bp-facts">
        <div className="bp-f"><label>From Bid</label><Link className="mono so-link" href={`/tenders/${o.tender.id}`}>{o.tender.bidNo}</Link></div>
        <div className="bp-f"><label>Order Value</label><b>{o.orderValue ? inr(o.orderValue) : '—'}</b></div>
        <div className="bp-f"><label>Owner</label><b>{o.tender.owner?.name ?? '—'}</b></div>
        <div className="bp-f">
          <label>Delivery Deadline</label>
          <b className={early && lateDays > 0 ? 'urgent' : ''}>{fmtDate(o.deliverBy)}</b>
          <small>{extended ? 'Approved Revised Deadline' : 'Original Contractual Date'}{early && lateDays > 0 ? ` · ${lateDays} days late` : early && o.deliverByDays != null ? ` · ${o.deliverByDays} days left` : ''}</small>
        </div>
        <div className="bp-f"><label>Order Documents</label><button type="button" className="linkish" onClick={() => choose('details')}>{orderDocs.length} attachment{orderDocs.length === 1 ? '' : 's'}<Arr up /></button></div>
      </div>

      <nav className="so-tabs" role="tablist" aria-label="Order stages">
        {shown.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={active === x.id} className={`so-tab${x.done ? ' done' : ''}`} onClick={() => choose(x.id)}>
            {x.done && <IconCheck className="i" stroke={2.4} />}{x.label}
          </button>
        ))}
      </nav>

      <div className="so-body">
        {active === 'details' && <DetailsTab o={o} reload={reload} removeDoc={removeDoc} lateDays={lateDays} />}
        {active === 'epbg' && <EpbgTab o={o} reload={reload} removeDoc={removeDoc} />}
        {active === 'delivery' && <DeliveryTab o={o} reload={reload} removeDoc={removeDoc} erpOn={!!info?.erp.enabled && !!info?.erp.configured} />}
        {active === 'atp' && <AtpSection o={o} reload={reload} removeDoc={removeDoc} canva={info?.canvaAcceptanceTemplateUrl ?? null} google={info?.calendar.on ? (atpEvent?.syncError ? 'error' : atpEvent?.googleEventId ? 'sent' : 'pending') : null} />}
        {active === 'invoice' && <InvoiceSection o={o} reload={reload} removeDoc={removeDoc} />}
        {active === 'payment' && <PaymentSection o={o} reload={reload} removeDoc={removeDoc} />}
        {active === 'warranty' && <WarrantyTab o={o} reload={reload} removeDoc={removeDoc} />}
      </div>

      {!!o.activityLogs?.length && (
        <div className="so-history">
          <Activity logs={o.activityLogs.slice(0, 4)} />
        </div>
      )}
      {editing && <EditOrder o={o} transit={(c, s) => transitFor(info, c, s)} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </div>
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

/** A titled section with an optional action on the right. */
function Sec({ title, sub, action, children }: { title: string; sub?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="so-sec2">
      <div className="so-sh"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{action}</div>
      {children}
    </section>
  );
}

/** Files of one kind: list (preview, download, remove) and an uploader, in a dialog. */
function FilesDialog({ o, title, type, editable, fields, reload, removeDoc, onClose, extra }: {
  o: Order; title: string; type: TenderDocument['type']; editable: boolean; fields?: Record<string, string>; reload: () => void;
  removeDoc: (d: TenderDocument) => Promise<void>; onClose: () => void; extra?: React.ReactNode;
}) {
  const files = o.documents.filter((d) => d.type === type);
  return (
    <Dialog title={title} onClose={onClose}>
      {extra}
      <DocList tender={o.tender} docs={files} canRemove={editable} onRemove={removeDoc} onChanged={reload} empty="No files attached yet" />
      {editable && <div style={{ marginTop: 12 }}><DocUploader tender={o.tender} type={type} endpoint={`/orders/${o.id}/documents`} fields={fields} label="Attach files" onDone={reload} /></div>}
      <p className="hint">Files upload as soon as you pick them. New files are added; earlier ones stay.</p>
    </Dialog>
  );
}

// ───────────── Supply Order tab ─────────────

function DetailsTab({ o, reload, removeDoc, lateDays }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void>; lateDays: number }) {
  const { can } = useAuth();
  const early = o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY';
  const [attach, setAttach] = useState(false);
  const docs = o.documents.filter((d) => d.type === 'ORDER_DOCUMENT' || d.type === 'BUYER_LETTER');
  const fields: [string, React.ReactNode][] = [
    ['Order no.', <span key="n" className="mono">{o.orderNo ?? '—'}</span>],
    ['GeM contract no.', o.gemContractNo ? <span key="g" className="mono">{o.gemContractNo}</span> : '—'],
    ['Order Date', fmtDate(o.orderDate)],
    ['Quantity', `${o.quantity ?? o.tender.quantity ?? '—'} units${o.awardedQty != null ? ` (awarded ${o.awardedQty})` : ''}`],
    ['Contractual Delivery Period', `${o.daysToDeliver} days`],
    ['Deliver at Site By', fmtDate(o.deliverBy)],
    ['Delivery Place', [o.deliveryCity, o.deliveryState].filter(Boolean).join(', ') || '—'],
    ['Dispatch from Surat By', o.dispatchBy ? `${fmtDate(o.dispatchBy)} · ${o.transitDays} days transit` : 'Not calculated · place not in the transit table'],
    ['Warranty', o.warrantyMonths ? `${o.warrantyMonths} months${o.warrantyEndsOn ? `, ends ${fmtDate(o.warrantyEndsOn)}` : ' from completion'}` : 'Not Recorded'],
    ['Final BOM', <span key="b">{o.delivery?.lines.length ? `${o.delivery.lines.length} items` : 'Pending'} · <Link className="linkish" href={`/final-bom?bid=${o.tender.id}`}>Open<Arr up /></Link>
      {o.erpBomName && <> · {o.erpLink ? <a className="linkish" href={o.erpLink} target="_blank" rel="noreferrer">{o.erpBomName} <IconExternalLink size={12} /></a> : <span className="mono">{o.erpBomName}</span>}</>}</span>],
  ];
  return (
    <>
      {o.stage === 'SUPPLY_ORDER' && can('supply_orders.edit') && <div className="so-banner hl"><ConfirmOrder o={o} reload={reload} /></div>}
      <Sec title="Order Particulars" sub="Contract record from the supply order"
        action={early && lateDays > 0 ? <Status ok={false} text={`${lateDays} Days Overdue`} /> : undefined}>
        <div className="so-grid">{fields.map(([l, v]) => <div key={l} className="so-fact"><span>{l}</span><b>{v}</b></div>)}</div>
        {o.erpError && <div className="alert warn" style={{ marginTop: 10 }}>Bid no. and customer were not written to ERPNext: {o.erpError}</div>}
      </Sec>

      <Sec title="Supply Order Documents" sub="The original order and later amendments or buyer letters"
        action={early && can('supply_orders.edit') ? <button type="button" className="btn sm" onClick={() => setAttach(true)}><IconPlus className="i" stroke={2} /> Attach Document</button> : undefined}>
        <div className="bp-tw">
          <table className="bp-table">
            <thead><tr><th>Document</th><th>Type</th><th>Added by / On</th><th className="r">Action</th></tr></thead>
            <tbody>
              {docs.length ? docs.map((d) => (
                <tr key={d.id}>
                  <td><div className="bp-task"><span className="so-file">{(d.fileName.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</span><div><b>{d.title ?? d.fileName}</b><small>{d.fileName}{d.size ? ` · ${Math.max(1, Math.round(d.size / 1024))} KB` : ''}</small></div></div></td>
                  <td>{d.type === 'BUYER_LETTER' ? 'Buyer Letter' : 'Supply Order'}</td>
                  <td className="muted">{d.uploadedBy?.name ?? '—'} · {fmtDateTime(d.uploadedAt)}</td>
                  <td className="r"><DocActions tender={o.tender} doc={d} onRemove={early && can('supply_orders.edit') && docs.length > 1 ? removeDoc : undefined} onChanged={reload} /></td>
                </tr>
              )) : <tr><td colSpan={4} className="so-empty">No Order PDF Yet</td></tr>}
            </tbody>
          </table>
        </div>
      </Sec>

      <div className="so-two">
        <ExtensionsTable o={o} reload={reload} />
        <QuantityTable o={o} reload={reload} removeDoc={removeDoc} />
      </div>
      {attach && <FilesDialog o={o} title="Attach Order Document" type="ORDER_DOCUMENT" editable reload={reload} removeDoc={removeDoc} onClose={() => setAttach(false)} />}
    </>
  );
}

function ExtensionsTable({ o, reload }: { o: Order; reload: () => void }) {
  const { can } = useAuth();
  const editable = (o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER') && can('delivery.edit');
  const [edit, setEdit] = useState<Order['extensions'][number] | 'new' | null>(null);
  return (
    <Sec title="Delivery Extensions" sub="Requests, approvals and LD if imposed"
      action={editable ? <button type="button" className="btn sm" onClick={() => setEdit('new')}><IconPlus className="i" stroke={2} /> Add Request</button> : undefined}>
      <div className="bp-tw">
        <table className="bp-table">
          <thead><tr><th>Requested Date</th><th>LD</th><th>Status</th>{editable && <th className="r">Action</th>}</tr></thead>
          <tbody>
            {o.extensions.length ? o.extensions.map((x) => (
              <tr key={x.id}>
                <td>{fmtDate(x.newDeliverBy)}<small className="bp-why">asked {fmtDate(x.requestedOn)}</small></td>
                <td>{x.ldAmount ? inr(x.ldAmount) : x.ldPercent != null ? `${Number(x.ldPercent)}%` : '—'}</td>
                <td><Status ok={x.approved} text={x.approved == null ? 'Requested' : x.approved ? 'Approved' : 'Rejected'} /></td>
                {editable && <td className="r"><button type="button" className="linkish" onClick={() => setEdit(x)}>View / Edit</button></td>}
              </tr>
            )) : <tr><td colSpan={editable ? 4 : 3} className="so-empty">No extension requests recorded.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="hint">Only approved requests move the deadline.</p>
      {edit && <ExtensionDialog o={o} ext={edit === 'new' ? null : edit} reload={reload} onClose={() => setEdit(null)} />}
    </Sec>
  );
}

function QuantityTable({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const editable = ['SUPPLY_ORDER', 'DELIVERY', 'ATP'].includes(o.stage) && can('supply_orders.edit');
  const [open, setOpen] = useState(false);
  return (
    <Sec title="Quantity Changes" sub="Buyer-approved changes within the contract limit"
      action={editable ? <button type="button" className="btn sm" onClick={() => setOpen(true)}><IconPlus className="i" stroke={2} /> Record Change</button> : undefined}>
      <div className="bp-tw">
        <table className="bp-table">
          <thead><tr><th>Quantity</th><th>Changed On</th><th>New Deliver-By</th></tr></thead>
          <tbody>
            {o.quantityChanges.length ? o.quantityChanges.map((q) => (
              <tr key={q.id}><td>{q.qtyBefore} → <b>{q.qtyAfter}</b></td><td>{fmtDate(q.changedOn)}</td><td>{q.newDeliverBy ? fmtDate(q.newDeliverBy) : '—'}</td></tr>
            )) : <tr><td colSpan={3} className="so-empty">No quantity changes recorded.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="hint">A change updates the quantity and value; check the ePBG and the Final BOM after.</p>
      {open && <QuantityDialog o={o} reload={reload} removeDoc={removeDoc} onClose={() => setOpen(false)} />}
    </Sec>
  );
}

function QuantityDialog({ o, reload, removeDoc, onClose }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState({ changedOn: toIstInput(new Date().toISOString(), 'date'), qtyAfter: '', newDeliverBy: '' });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  const letters = o.documents.filter((d) => d.type === 'BUYER_LETTER');
  const before = o.quantity ?? o.tender.quantity;
  return (
    <Dialog title="Record Quantity Change" onClose={onClose}>
      <p className="hint" style={{ marginTop: 0 }}>Now {before ?? '—'} units{o.orderValue ? ` · ${inr(o.orderValue)}` : ''}. Attach the buyer&apos;s letter first, then save the change.</p>
      <DocList tender={o.tender} docs={letters} canRemove onRemove={removeDoc} onChanged={reload} empty="No letter attached" />
      <div style={{ margin: '8px 0 12px' }}><DocUploader tender={o.tender} type="BUYER_LETTER" endpoint={`/orders/${o.id}/documents`} label="Attach the buyer's letter" onDone={reload} /></div>
      <div className="form">
        <Field label="Changed on" required type="date" value={f.changedOn} onChange={set('changedOn')} />
        <Field label="New quantity" required type="number" min={1} value={f.qtyAfter} onChange={set('qtyAfter')} />
        <Field label="New deliver-by" type="date" value={f.newDeliverBy} onChange={set('newDeliverBy')} hint="If the buyer gave one" />
      </div>
      <Footer error={error} busy={busy} label="Save quantity change" disabled={!f.changedOn || !(Number(f.qtyAfter) >= 1) || Number(f.qtyAfter) === before}
        onClick={async () => { if (await run(() => api(`/orders/${o.id}/quantity-changes`, { body: { changedOn: fromIstInput(f.changedOn), qtyAfter: Number(f.qtyAfter), newDeliverBy: fromIstInput(f.newDeliverBy) } }), 'Quantity Changed')) onClose(); }} />
    </Dialog>
  );
}

// ───────────── ePBG tab (Accounts, alongside delivery) ─────────────

function EpbgTab({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const e = o.epbg;
  const canEdit = can('epbg.edit') && o.stage !== 'SUPPLY_ORDER';
  const files = o.documents.filter((d) => d.type === 'EPBG_DOCUMENT');
  const [dlg, setDlg] = useState<'details' | 'doc' | null>(null);
  const complete = !!e && files.length > 0;
  const reminder = e ? new Date(new Date(e.validUntil).getTime() - 60 * DAY).toISOString() : null;
  return (
    <>
      <div className={`so-banner${!complete && o.stage !== 'SUPPLY_ORDER' ? ' hl' : ''}`}>
        <div>
          <div className="bp-eyebrow">Accounts · Alongside Delivery</div>
          <b>{complete ? 'ePBG recorded' : e ? 'Attach the ePBG Document' : 'Record the Performance Bank Guarantee'}</b>
          <span className="muted">{o.stage === 'SUPPLY_ORDER' ? 'Opens once the supply order is confirmed.' : complete ? 'Details and document are in.' : e ? 'Details saved; the document is still needed.' : 'Number, bank, amount, validity and the document.'}</span>
        </div>
        {canEdit && <button type="button" className="btn pri" onClick={() => setDlg(e && !files.length ? 'doc' : 'details')}>{complete ? 'Edit Guarantee' : e ? 'Attach Document' : 'Enter ePBG Details'}<Arr /></button>}
      </div>
      <div className="so-ep">
        <Sec title="Guarantee Details" action={e && canEdit ? <button type="button" className="linkish" onClick={() => setDlg('details')}>Edit Details<Arr up /></button> : undefined}>
          <div className="so-grid two">
            {([['ePBG number', e?.number ? <span className="mono" key="n">{e.number}</span> : 'Not Recorded'], ['Bank', e?.bank ?? 'Not Recorded'], ['Guarantee Amount', e?.amount ? inr(e.amount) : '—'],
              ['Submitted On', e ? fmtDate(e.submittedOn) : '—'], ['Valid Until', e ? fmtDate(e.validUntil) : '—'], ['Expiry Reminder (60 Days Before)', reminder ? fmtDate(reminder) : '—']] as [string, React.ReactNode][])
              .map(([l, v]) => <div key={l} className="so-fact"><span>{l}</span><b>{v}</b></div>)}
          </div>
          {o.epbgSuggested && <div className="so-notice">Expected amount {inr(o.epbgSuggested)} (5% of the order value). Check the rate in the contract; GeM contracts often state it.</div>}
        </Sec>
        <Sec title="ePBG Document" action={<Dot ok={files.length > 0} />}>
          <div className="bp-tw">
            <div className="so-doc">
              <span className="so-file">PDF</span>
              <div><b>{files[0]?.fileName ?? 'Performance Bank Guarantee'}</b><small className="bp-why">{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} attached` : 'Not Attached Yet'}</small></div>
              <button type="button" className="btn sm" onClick={() => setDlg('doc')}>{files.length ? 'Manage' : canEdit ? '↑ Attach' : 'View'}</button>
            </div>
            <div className="so-rem"><b>Validity</b><br />{o.epbgValidMonths ? `${o.epbgValidMonths} months as the bid asks.` : 'As the contract asks.'} A reminder goes 60 days before expiry.</div>
          </div>
        </Sec>
      </div>
      <div className="so-foot">
        <div><b>{complete ? '✓ ePBG done' : 'ePBG checklist'}</b><span className="muted">{e ? '✓ Details recorded' : 'Details Pending'} · {files.length ? '✓ Document attached' : 'Document Pending'}</span></div>
        <Status ok={complete ? true : null} text={complete ? 'Completed' : 'Action Required'} />
      </div>
      {dlg === 'details' && <EpbgDialog o={o} reload={reload} onClose={() => setDlg(null)} />}
      {dlg === 'doc' && <FilesDialog o={o} title="ePBG Document" type="EPBG_DOCUMENT" editable={canEdit} reload={reload} removeDoc={removeDoc} onClose={() => setDlg(null)} />}
    </>
  );
}

function EpbgDialog({ o, reload, onClose }: { o: Order; reload: () => void; onClose: () => void }) {
  const e = o.epbg;
  const today = toIstInput(new Date().toISOString(), 'date');
  const [f, setF] = useState({
    number: e?.number ?? '', bank: e?.bank ?? '', amount: e?.amount ?? (o.epbgSuggested ? String(o.epbgSuggested) : ''),
    submittedOn: toIstInput(e?.submittedOn ?? null, 'date') || today,
    validUntil: toIstInput(e?.validUntil ?? null, 'date') || (o.epbgValidMonths ? toIstInput(addMonthsIst(new Date().toISOString(), o.epbgValidMonths), 'date') : ''),
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  return (
    <Dialog title="ePBG Details" onClose={onClose}>
      <div className="form">
        <Field label="ePBG number" required value={f.number} onChange={set('number')} maxLength={60} />
        <BankPick value={f.bank} onChange={set('bank')} />
        <Field label="Amount (₹)" required type="number" min={1} value={f.amount} onChange={set('amount')} error={f.amount ? amountError(f.amount) : ''} hint={o.epbgSuggested ? `Expected ${inr(o.epbgSuggested)} (5% of the order value); check the contract's rate` : undefined} />
        <Field label="Submitted on" required type="date" value={f.submittedOn} onChange={set('submittedOn')} />
        <Field label="Valid until" required type="date" value={f.validUntil} onChange={set('validUntil')} hint={o.epbgValidMonths ? `Bid asks for ${o.epbgValidMonths} months. A reminder goes 60 days before expiry.` : 'A reminder goes 60 days before expiry.'} />
      </div>
      {o.epbgValidMonths && f.submittedOn && (
        <button type="button" className="btn sm" onClick={() => set('validUntil')(toIstInput(addMonthsIst(fromIstInput(f.submittedOn)!, o.epbgValidMonths!), 'date'))}>Use {o.epbgValidMonths} months from submission</button>
      )}
      <Footer error={error} busy={busy} label="Save ePBG" disabled={!f.number.trim() || !f.bank.trim() || !f.amount || !!amountError(f.amount) || !f.submittedOn || !f.validUntil || f.validUntil < f.submittedOn}
        onClick={async () => { if (await run(() => api(`/orders/${o.id}/epbg`, { method: 'PUT', body: { number: f.number.trim(), bank: f.bank.trim(), amount: Number(f.amount), submittedOn: fromIstInput(f.submittedOn), validUntil: fromIstInput(f.validUntil) } }), 'ePBG saved')) onClose(); }} />
    </Dialog>
  );
}

/** The 12 public sector (nationalised) banks, as of 2026. */
const PSU_BANKS = ['State Bank of India', 'Bank of Baroda', 'Bank of India', 'Bank of Maharashtra', 'Canara Bank', 'Central Bank of India',
  'Indian Bank', 'Indian Overseas Bank', 'Punjab & Sind Bank', 'Punjab National Bank', 'UCO Bank', 'Union Bank of India'];
/** Private sector banks that commonly issue ePBGs. */
const PRIVATE_BANKS = ['Axis Bank', 'HDFC Bank', 'ICICI Bank', 'IDBI Bank', 'IDFC First Bank', 'IndusInd Bank', 'Kotak Mahindra Bank', 'Yes Bank'];
const OTHER = '__other';

/** Bank dropdown: nationalised banks first, then private; "Other" types any name. */
function BankPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const listed = [...PSU_BANKS, ...PRIVATE_BANKS].includes(value);
  const [other, setOther] = useState(!!value && !listed);
  return (
    <div className="field">
      <label className="req" htmlFor="f-bank">Bank</label>
      <select id="f-bank" value={other ? OTHER : value} onChange={(e) => {
        if (e.target.value === OTHER) { setOther(true); onChange(''); } else { setOther(false); onChange(e.target.value); }
      }}>
        <option value="">Select Bank</option>
        <optgroup label="Nationalised banks">{PSU_BANKS.map((b) => <option key={b}>{b}</option>)}</optgroup>
        <optgroup label="Private banks">{PRIVATE_BANKS.map((b) => <option key={b}>{b}</option>)}</optgroup>
        <option value={OTHER}>Other…</option>
      </select>
      {other && <input style={{ marginTop: 6 }} aria-label="Bank name" placeholder="Bank name" value={value} maxLength={120} onChange={(e) => onChange(e.target.value)} autoFocus />}
    </div>
  );
}

// ───────────── Delivery tab ─────────────

const LOT_LABEL = { PLANNED: 'Planned', DISPATCHED: 'Dispatched', DELIVERED: 'Delivered' } as const;

function DeliveryTab({ o, reload, removeDoc, erpOn }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void>; erpOn: boolean }) {
  const { can } = useAuth();
  const open = ['SUPPLY_ORDER', 'DELIVERY', 'ATP'].includes(o.stage);
  const editable = open && can('delivery.edit');
  const [lot, setLot] = useState<Order['consignments'][number] | 'new' | null>(null);
  const [files, setFiles] = useState<TenderDocument['type'] | null>(null);
  const [showLines, setShowLines] = useState(false);
  const { busy, error, run } = useRun(reload);
  const total = o.quantity ?? o.tender.quantity ?? 0;
  const sumOf = (st: string) => o.consignments.filter((c) => c.status === st).reduce((a, c) => a + c.qty, 0);
  const delivered = o.consignments.length ? sumOf('DELIVERED') : (o.deliveredQty ?? 0);
  const dispatched = sumOf('DISPATCHED');
  const planned = sumOf('PLANNED');
  const inLots = delivered + dispatched + planned;
  const notInLot = Math.max(0, total - (o.consignments.length ? inLots : delivered));
  const lotsDelivered = o.consignments.filter((c) => c.status === 'DELIVERED').length;
  const pct = (n: number) => `${total ? Math.min(100, (n / total) * 100) : 0}%`;
  const challans = o.documents.filter((d) => d.type === 'DELIVERY_CHALLAN');
  const has = (t: TenderDocument['type']) => o.documents.some((d) => d.type === t);
  const lines = o.delivery?.lines ?? [];
  const docRows: { type: TenderDocument['type'] | 'BOM'; label: string; ok: boolean; extra?: React.ReactNode }[] = [
    { type: 'DELIVERY_CHALLAN', label: 'Delivery Challan', ok: o.consignments.length ? o.consignments.every((c) => !!c.challanDocId) && o.consignments.length > 0 : has('DELIVERY_CHALLAN') },
    { type: 'BOM', label: 'Total Deliverables', ok: lines.length > 0 && lines.every((l) => l.deliveredQty != null) },
  ];
  const docsDone = docRows.filter((r) => r.ok).length;
  const note = (r: (typeof docRows)[number]) => {
    if (r.type === 'BOM') return lines.length ? `${lines.length} items · ${lines.filter((l) => l.deliveredQty != null).length} with delivered quantity` : 'Final BOM Not Entered';
    const list = o.documents.filter((d) => d.type === r.type);
    return list.length ? `${list.length} file${list.length === 1 ? '' : 's'} · ${list[0]!.fileName}${list.length > 1 ? ` +${list.length - 1} more` : ''}` : 'No Files Attached';
  };
  return (
    <>
      <div className="so-metrics">
        <div>
          <label>Delivery Progress</label>
          <strong>{delivered} <span>/ {total} units delivered</span></strong>
          <span className="so-prog" aria-hidden>
            <i className="d" style={{ width: pct(delivered) }} /><i className="t" style={{ width: pct(dispatched) }} /><i className="p" style={{ width: pct(planned) }} />
          </span>
          <small className="so-legend"><b className="d" />{delivered} delivered <b className="t" />{dispatched} dispatched <b className="p" />{planned} planned</small>
        </div>
        <div><label>Not in a Lot</label><strong>{notInLot}</strong><small>{notInLot ? 'Units Still to Plan' : 'All Units Planned in Lots'}</small></div>
        <div><label>Consignments</label><strong>{o.consignments.length}</strong><small>{lotsDelivered} delivered · {o.consignments.length - lotsDelivered} open</small></div>
        <div><label>Delivery Documents</label><strong>{docsDone} <span>/ {docRows.length}</span></strong><small>{docRows.length - docsDone} pending · acceptance and training are in ATP</small></div>
      </div>

      <Sec title="Consignments" sub="Each delivery lot, its quantity and challan"
        action={editable ? <button type="button" className="btn sm" disabled={notInLot === 0 && o.consignments.length > 0} title={notInLot === 0 && o.consignments.length > 0 ? 'All units are in lots. Edit a lot to split it.' : undefined} onClick={() => setLot('new')}><IconPlus className="i" stroke={2} /> Add Lot</button> : undefined}>
        <div className="bp-tw">
          <table className="bp-table">
            <thead><tr><th>Lot</th><th>Quantity</th><th>Delivery Date</th><th>Delivery Challan</th><th>Status</th>{editable && <th className="r">Action</th>}</tr></thead>
            <tbody>
              {o.consignments.length ? o.consignments.map((c) => (
                <tr key={c.id}>
                  <td><b>Lot {String(c.lot).padStart(2, '0')}</b></td>
                  <td>{c.qty} units<small className="bp-why">{total ? `${Math.round((c.qty / total) * 100)}% of order` : ''}</small></td>
                  <td>{c.deliveredOn ? fmtDate(c.deliveredOn) : c.dispatchDate ? <>{fmtDate(c.dispatchDate)}<small className="bp-why">dispatch</small></> : '—'}</td>
                  <td>{c.challanDocId ? (challans.find((d) => d.id === c.challanDocId)?.fileName ?? 'Attached') : '—'}</td>
                  <td><Status ok={c.status === 'DELIVERED' ? true : null} text={LOT_LABEL[c.status]} /></td>
                  {editable && (
                    <td className="r">
                      <span className="docact">
                        {c.status !== 'DELIVERED' && (
                          <button type="button" className="btn sm" disabled={busy} title="Set this lot to Delivered, delivered today"
                            onClick={() => run(() => api(`/orders/${o.id}/consignments/${c.id}`, { method: 'PATCH', body: { lot: c.lot, qty: c.qty, status: 'DELIVERED', dispatchDate: c.dispatchDate } }), `Lot ${c.lot} delivered`)}>
                            <IconCheck className="i" stroke={2} /> Mark delivered
                          </button>
                        )}
                        <button type="button" className="linkish" onClick={() => setLot(c)}>Edit<Arr up /></button>
                      </span>
                    </td>
                  )}
                </tr>
              )) : <tr><td colSpan={editable ? 6 : 5} className="so-empty">No consignments yet. Add a lot to record a delivery.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="hint">Only lots marked Delivered count toward delivery progress. Lots together cannot go over the order quantity.</p>
      </Sec>

      <Sec title="Delivery Documents" sub={`${docsDone}/${docRows.length} done · acceptance certificate and training sheet are in the ATP tab`}>
        <div className="bp-tw">
          <table className="bp-table">
            <thead><tr><th>Document</th><th>Status</th><th className="r">Action</th></tr></thead>
            <tbody>
              {docRows.map((r) => (
                <tr key={r.type}>
                  <td><div className="bp-task"><span className="so-file">▤</span><div><b>{r.label}</b><small>{note(r)}</small>{r.extra}</div></div></td>
                  <td><Dot ok={r.ok} /></td>
                  <td className="r">
                    {r.type === 'BOM'
                      ? <button type="button" className="btn sm" onClick={() => setShowLines(!showLines)}>{showLines ? 'Hide' : editable ? 'Enter Delivered' : 'View'}</button>
                      : (r.type === 'DELIVERY_CHALLAN' && o.consignments.length) ? <span className="muted" style={{ fontSize: 12 }}>On Each Lot</span>
                        : <button type="button" className="btn sm" onClick={() => setFiles(r.type as TenderDocument['type'])}>{o.documents.some((d) => d.type === r.type) ? 'Manage Files' : editable ? '↑ Attach files' : 'View'}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {showLines && <Deliverables o={o} reload={reload} editable={editable} erpOn={erpOn} />}
      </Sec>

      {o.stage === 'DELIVERY' && can('delivery.edit') && (
        <div className="so-foot">
          <div>
            <b>{o.deliveryMissing.length ? 'Delivery Checklist' : 'Ready to Complete Delivery'}</b>
            <span className="muted">{[delivered >= total && total > 0 ? '✓ All units delivered' : `${Math.max(0, total - delivered)} units pending`, o.deliveryMissing.length ? `Still needed: ${o.deliveryMissing.join(', ')}` : '✓ Documents complete'].join(' · ')}</span>
          </div>
          <button type="button" className="btn pri" disabled={busy || o.deliveryMissing.length > 0} onClick={() => run(() => api(`/orders/${o.id}/delivery-done`, { method: 'POST' }), 'Delivery Marked Done')}>
            <IconCheck className="i" stroke={2} /> Mark delivery done
          </button>
        </div>
      )}
      {o.delivery?.doneAt && <div className="so-foot"><div><b>✓ Delivery done</b><span className="muted">{fmtDate(o.delivery.doneAt)}</span></div></div>}
      {error && <div className="alert bad" style={{ marginTop: 10 }}>{error}</div>}
      {lot && <LotDialog o={o} lot={lot === 'new' ? null : lot} reload={reload} onClose={() => setLot(null)} />}
      {files && <FilesDialog o={o} title={docRows.find((r) => r.type === files)!.label} type={files} editable={editable} reload={reload} removeDoc={removeDoc} onClose={() => setFiles(null)} />}
    </>
  );
}

/** Ordered vs delivered quantities, from the Final BOM. */
function Deliverables({ o, reload, editable, erpOn }: { o: Order; reload: () => void; editable: boolean; erpOn: boolean }) {
  const { can } = useAuth();
  const [lines, setLines] = useState<DeliveryLine[]>(o.delivery?.lines ?? []);
  const [bom, setBom] = useState(false);
  const { busy, error, run } = useRun(reload);
  useEffect(() => setLines(o.delivery?.lines ?? []), [o.delivery]);
  const dirty = JSON.stringify(lines.map((l) => [l.section, l.item, l.orderedQty, l.deliveredQty])) !== JSON.stringify((o.delivery?.lines ?? []).map((l) => [l.section, l.item, l.orderedQty, l.deliveredQty]));
  return (
    <div className="so-lines">
      {editable ? (
        <>
          <LinesEditor lines={lines} onChange={setLines} delivered />
          <div className="row" style={{ marginTop: 10 }}>
            <Link className="btn sm" href={`/final-bom?bid=${o.tender.id}`}>Open Final BOM<Arr up /></Link>
            {erpOn && can('supply_orders.edit') && <button type="button" className="btn sm" onClick={() => setBom(true)}>Fill from an ERPNext BOM</button>}
            <button type="button" className="btn sm" disabled={!lines.length} onClick={() => setLines(lines.map((l) => ({ ...l, deliveredQty: l.orderedQty })))}>All Delivered as Ordered</button>
            <button type="button" className="btn pri sm" disabled={busy || !dirty || lines.some((l) => !l.section.trim() || !l.item.trim())}
              onClick={() => run(() => api(`/orders/${o.id}/lines`, { method: 'PUT', body: { lines } }), 'Quantities Saved')}>{busy && <span className="spin" />} Save quantities</button>
          </div>
          {dirty && <p className="hint">Save the quantities before marking the delivery done.</p>}
        </>
      ) : lines.length ? (
        <div className="tw">
          <table>
            <thead><tr><th>Section</th><th>Item</th><th className="num">Ordered</th><th className="num">Delivered</th></tr></thead>
            <tbody>{lines.map((l, i) => <tr key={i}><td>{l.section}</td><td className="wrap">{l.item}</td><td className="num">{l.orderedQty}</td><td className="num">{l.deliveredQty ?? '—'}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <p className="muted">No deliverables yet. <Link href={`/final-bom?bid=${o.tender.id}`}>Enter the Final BOM</Link>.</p>}
      {error && <div className="alert bad" style={{ marginTop: 10 }}>{error}</div>}
      {bom && <BomDialog orderId={o.id} onClose={() => setBom(false)} onDone={() => { setBom(false); reload(); }} />}
    </div>
  );
}

// ───────────── Warranty tab ─────────────

const addMonthsIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`); const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
};
const minusDaysIso = (iso: string, n: number) => new Date(new Date(`${iso}T00:00:00Z`).getTime() - n * DAY).toISOString().slice(0, 10);

/** Warranty: validity with its 90-day expiry reminder, and the buyer's performance certificate (asked, received, attached). */
function WarrantyTab({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const started = ['COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'].includes(o.stage);
  const canW = started && can('supply_orders.edit');
  const canC = !!o.atp && ['ATP', 'COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'].includes(o.stage) && can('atp.edit');
  const [dlg, setDlg] = useState<'warranty' | 'request' | 'cert' | null>(null);
  const a = o.atp;
  const files = o.documents.filter((d) => d.type === 'PERFORMANCE_CERTIFICATE');
  const start = o.warrantyStartsOn ?? a?.completedAt ?? null;
  const ends = o.warrantyEndsOn;
  const today = toIstInput(new Date().toISOString(), 'date');
  const endIso = ends ? toIstInput(ends, 'date') : null;
  const reminder = endIso ? minusDaysIso(endIso, 90) : null;
  const left = endIso ? Math.round((new Date(`${endIso}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / DAY) : null;
  const w: [string, boolean | null] = !o.warrantyMonths || !endIso ? ['Not Recorded', null] : start && toIstInput(start, 'date') > today ? ['Scheduled', null] : left! <= 0 ? ['Expired', false] : left! <= 90 ? ['Expiring Soon', null] : ['Active', true];
  const received = !!a?.perfCertReceivedOn && files.length > 0;
  const c: [string, boolean | null] = received ? ['Received', true] : a?.perfCertRequestedOn ? ['Requested', null] : ['Not Asked Yet', null];
  const fact = (l: string, v: React.ReactNode) => <div key={l} className="so-fact"><span>{l}</span><b>{v}</b></div>;
  const step = (n: number, label: string, done: boolean, cur: boolean) => <span className={`wt-step${done ? ' done' : cur ? ' cur' : ''}`}><i>{done ? '✓' : n}</i>{label}</span>;
  return (
    <>
      <div className="so-banner">
        <div><div className="bp-eyebrow">Post-Delivery</div><b>Warranty</b><span className="muted">Warranty validity and the buyer-issued performance certificate.</span></div>
        <Status ok={received && w[0] === 'Expired' ? true : null} text={received && w[0] === 'Expired' ? 'Records Complete' : 'Tracking'} />
      </div>
      <div className="so-metrics">
        <div><label>Warranty Duration</label><strong className="sm">{o.warrantyMonths ? `${o.warrantyMonths} months` : 'Not Recorded'}</strong><small>From Completion</small></div>
        <div><label>Warranty Starts</label><strong className="sm">{start ? fmtDate(start) : '—'}</strong><small>{o.warrantyStartsOn ? 'Recorded Start' : 'ATP Completion by Default'}</small></div>
        <div><label>Warranty Ends</label><strong className="sm">{ends ? fmtDate(ends) : '—'}</strong><small>{left == null ? 'Awaiting Warranty Duration' : left > 0 ? `${left} days remaining` : left === 0 ? 'Expires Today' : 'Warranty Period Over'}</small></div>
        <div><label>Performance Certificate</label><strong className="sm">{c[0]}</strong><small>{files.length ? `${files.length} attachment${files.length === 1 ? '' : 's'}` : 'Needed for Future Bids'}</small></div>
      </div>
      <div className="so-two">
        <Sec title="Warranty Details" sub="Contractual warranty period and expiry tracking" action={<Status ok={w[1]} text={w[0]} />}>
          <div className="so-grid two">{fact('Warranty Duration', o.warrantyMonths ? `${o.warrantyMonths} months` : 'Not Recorded')}{fact('Start Date', start ? fmtDate(start) : '—')}{fact('Expiry Date', ends ? fmtDate(ends) : '—')}{fact('Reminder Date', reminder ? fmtDate(reminder) : '—')}</div>
          <div className="so-notice" style={{ borderLeftColor: '#9CA4AD', background: '#F7F8F9', color: 'var(--muted)' }}>
            <b style={{ color: 'var(--text)' }}>Expiry Reminder</b><br />
            {reminder ? `The owner gets a reminder on ${fmtDate(reminder)} (90 days before expiry)${reminder <= today ? ' · reminder window reached' : ''}.` : 'A reminder goes 90 days before the warranty ends.'}
          </div>
          {o.warrantyNote && <p className="hint">{o.warrantyNote}</p>}
          {canW && <div className="row end" style={{ marginTop: 12 }}><button type="button" className="btn pri" onClick={() => setDlg('warranty')}>{o.warrantyMonths ? 'Edit Warranty' : 'Record Warranty'}<Arr up /></button></div>}
          {!started && <p className="hint">The warranty starts once the ATP is done.</p>}
        </Sec>
        <Sec title="Performance Certificate" sub="Buyer-issued evidence for future bids (past performance)" action={<Status ok={c[1]} text={c[0]} />}>
          <div className="wt-line">
            {step(1, 'Requested', !!a?.perfCertRequestedOn, !a?.perfCertRequestedOn)}<span className="wt-con" />
            {step(2, 'Received', !!a?.perfCertReceivedOn, !!a?.perfCertRequestedOn && !a?.perfCertReceivedOn)}<span className="wt-con" />
            {step(3, 'Attached', files.length > 0, !!a?.perfCertReceivedOn && !files.length)}
          </div>
          <div className="so-grid two">
            {fact('Requested On', a?.perfCertRequestedOn ? fmtDate(a.perfCertRequestedOn) : '—')}{fact('Next Follow-Up', a?.perfCertFollowUpOn ? fmtDate(a.perfCertFollowUpOn) : '—')}
            {fact('Received On', a?.perfCertReceivedOn ? fmtDate(a.perfCertReceivedOn) : '—')}{fact('Documents', `${files.length} attached`)}
          </div>
          {a?.perfCertNote && <p className="hint">{a.perfCertNote}</p>}
          <div className="bp-tw" style={{ marginTop: 12 }}>
            {files.length ? files.map((d) => (
              <div key={d.id} className="so-doc">
                <span className="so-file">{(d.fileName.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</span>
                <div><b>{d.title ?? d.fileName}</b><small className="bp-why">{d.size ? `${Math.max(1, Math.round(d.size / 1024))} KB · ` : ''}{fmtDateTime(d.uploadedAt)}</small></div>
                <DocActions tender={o.tender} doc={d} />
              </div>
            )) : <div className="so-empty"><b style={{ display: 'block', color: 'var(--text)' }}>No Certificate Attached</b>Attach the buyer-issued performance certificate when it comes.</div>}
          </div>
          {canC && (
            <div className="row end" style={{ marginTop: 12 }}>
              <button type="button" className="btn" onClick={() => setDlg('request')}>{a?.perfCertRequestedOn || a?.perfCertReceivedOn ? 'Edit Request / Follow-Up' : 'Mark as Requested'}</button>
              <button type="button" className="btn pri" onClick={() => setDlg('cert')}>{files.length ? 'Manage Certificate' : <><IconPlus className="i" stroke={2} /> Attach Certificate</>}</button>
            </div>
          )}
        </Sec>
      </div>
      {dlg === 'warranty' && <WarrantyDialog o={o} start={start} reload={reload} onClose={() => setDlg(null)} />}
      {dlg === 'request' && <PerfRequestDialog o={o} reload={reload} onClose={() => setDlg(null)} />}
      {dlg === 'cert' && <FilesDialog o={o} title="Performance Certificate" type="PERFORMANCE_CERTIFICATE" editable={canC} reload={reload} removeDoc={removeDoc} onClose={() => setDlg(null)}
        extra={<p className="hint" style={{ marginTop: 0 }}>Attaching it marks the certificate received today, unless a received date is already recorded under “Edit request / follow-up”.</p>} />}
    </>
  );
}

function WarrantyDialog({ o, start, reload, onClose }: { o: Order; start: string | null; reload: () => void; onClose: () => void }) {
  const [f, setF] = useState({ months: o.warrantyMonths ? String(o.warrantyMonths) : '', startsOn: toIstInput(start, 'date'), note: o.warrantyNote ?? '' });
  const { busy, error, run } = useRun(reload);
  const m = Number(f.months);
  const ok = Number.isInteger(m) && m >= 1 && m <= 600 && !!f.startsOn;
  const end = ok ? addMonthsIso(f.startsOn, m) : null;
  return (
    <Dialog title={o.warrantyMonths ? 'Edit Warranty' : 'Record Warranty'} onClose={onClose}>
      <div className="form">
        <Field label="Warranty duration (months)" required type="number" min={1} max={600} value={f.months} onChange={(v) => setF({ ...f, months: v })} />
        <Field label="Warranty starts on" required type="date" value={f.startsOn} onChange={(v) => setF({ ...f, startsOn: v })} hint={o.atp?.completedAt ? `ATP completed ${fmtDate(o.atp.completedAt)}. Change only if the contract says so.` : undefined} />
        <Field label="Remarks / contractual reference" full textarea value={f.note} onChange={(v) => setF({ ...f, note: v })} maxLength={500} />
      </div>
      <div className="bp-tw so-sum" style={{ margin: '12px 0' }}>
        <div><span>Calculated Expiry</span><b>{end ? fmtDate(end) : '—'}</b></div>
        <div><span>Reminder (90 Days Before Expiry)</span><b>{end ? fmtDate(minusDaysIso(end, 90)) : '—'}</b></div>
      </div>
      <Footer error={error} busy={busy} label="Save warranty" disabled={!ok}
        onClick={async () => { if (await run(() => api(`/orders/${o.id}/warranty`, { method: 'PUT', body: { months: m, startsOn: fromIstInput(f.startsOn), note: f.note.trim() || undefined } }), 'Warranty Saved')) onClose(); }} />
    </Dialog>
  );
}

function PerfRequestDialog({ o, reload, onClose }: { o: Order; reload: () => void; onClose: () => void }) {
  const a = o.atp;
  const today = toIstInput(new Date().toISOString(), 'date');
  const [f, setF] = useState({
    requestedOn: toIstInput(a?.perfCertRequestedOn ?? null, 'date') || today, followUpOn: toIstInput(a?.perfCertFollowUpOn ?? null, 'date'),
    receivedOn: toIstInput(a?.perfCertReceivedOn ?? null, 'date'), note: a?.perfCertNote ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  const err = f.requestedOn > today ? 'request' : f.followUpOn && f.followUpOn < f.requestedOn ? 'follow' : f.receivedOn && (f.receivedOn > today || f.receivedOn < f.requestedOn) ? 'received' : '';
  return (
    <Dialog title="Performance Certificate Request" onClose={onClose}>
      <div className="form">
        <Field label="Asked from the buyer on" required type="date" value={f.requestedOn} onChange={set('requestedOn')} error={err === 'request' ? 'Cannot Be in the Future' : ''} />
        <Field label="Next follow-up" type="date" value={f.followUpOn} onChange={set('followUpOn')} error={err === 'follow' ? 'Cannot Be Before the Request' : ''} hint="You get a reminder that day." />
        <Field label="Received on" type="date" value={f.receivedOn} onChange={set('receivedOn')} error={err === 'received' ? 'Between the Request and Today' : ''} hint="Leave empty until it comes." />
        <Field label="Remarks" full textarea value={f.note} onChange={set('note')} maxLength={500} />
      </div>
      <p className="hint">This records the request only; nothing is sent to the buyer.</p>
      <Footer error={error} busy={busy} label="Save request" disabled={!f.requestedOn || !!err}
        onClick={async () => {
          const ok = await run(() => api(`/orders/${o.id}/perf-cert`, { method: 'PUT', body: { requestedOn: fromIstInput(f.requestedOn), followUpOn: fromIstInput(f.followUpOn), receivedOn: fromIstInput(f.receivedOn), note: f.note.trim() || undefined } }), 'Saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

function LotDialog({ o, lot, reload, onClose }: { o: Order; lot: Order['consignments'][number] | null; reload: () => void; onClose: () => void }) {
  const total = o.quantity ?? o.tender.quantity ?? null;
  const others = o.consignments.filter((c) => c.id !== lot?.id).reduce((n, c) => n + c.qty, 0);
  const free = total == null ? null : Math.max(0, total - others);
  const [f, setF] = useState({
    lot: String(lot?.lot ?? o.consignments.reduce((m, c) => Math.max(m, c.lot), 0) + 1), qty: lot ? String(lot.qty) : free ? String(free) : '',
    dispatchDate: toIstInput(lot?.dispatchDate ?? null, 'date'), status: lot?.status ?? 'PLANNED', deliveredOn: toIstInput(lot?.deliveredOn ?? null, 'date'),
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  const body = { lot: Number(f.lot), qty: Number(f.qty), status: f.status, dispatchDate: fromIstInput(f.dispatchDate), deliveredOn: fromIstInput(f.deliveredOn) };
  return (
    <Dialog title={lot ? `Lot ${lot.lot}` : 'Add Lot'} onClose={onClose}>
      <div className="form">
        <Field label="Lot no." required type="number" min={1} value={f.lot} onChange={set('lot')} />
        <Field label="Quantity" required type="number" min={1} max={free ?? undefined} value={f.qty} onChange={set('qty')}
          error={free != null && Number(f.qty) > free ? `Only ${free} of ${total} units are free for this lot` : ''}
          hint={free != null ? `${free} of ${total} units free for this lot` : undefined} />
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
          <h3 className="sub">Challan for This Lot</h3>
          <DocUploader tender={o.tender} type="DELIVERY_CHALLAN" endpoint={`/orders/${o.id}/documents`} fields={{ consignmentId: lot.id }} label={`Attach the challan for lot ${lot.lot}`} onDone={reload} />
        </div>
      )}
      <Footer error={error} busy={busy} label={lot ? 'Save Lot' : 'Add Lot'} disabled={!(Number(f.lot) >= 1) || !(Number(f.qty) >= 1) || (free != null && Number(f.qty) > free)}
        onClick={async () => {
          const ok = await run(() => (lot ? api(`/orders/${o.id}/consignments/${lot.id}`, { method: 'PATCH', body }) : api(`/orders/${o.id}/consignments`, { body })), lot ? 'Lot Saved' : 'Lot Added');
          if (ok) onClose();
        }}>
        {lot && <button type="button" className="btn danger" disabled={busy} onClick={async () => { if (await run(() => api(`/orders/${o.id}/consignments/${lot.id}`, { method: 'DELETE' }), 'Lot Removed')) onClose(); }}>Remove</button>}
      </Footer>
    </Dialog>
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
          <label htmlFor="ext-ok">Buyer&apos;s Answer</label>
          <select id="ext-ok" value={f.approved} onChange={(e) => set('approved')(e.target.value)}>
            <option value="">Pending</option><option value="yes">Approved</option><option value="no">Rejected</option>
          </select>
        </div>
        <Field label="LD %" type="number" min={0} max={100} value={f.ldPercent} onChange={set('ldPercent')} hint={o.orderValue && Number(f.ldPercent) > 0 ? `≈ ${inr(Math.round(Number(o.orderValue) * Number(f.ldPercent)) / 100)} of the order value` : 'Liquidated Damages, If Any'} />
        <Field label="Note" full value={f.note} onChange={set('note')} maxLength={1000} />
      </div>
      <Footer error={error} busy={busy} label="Save" disabled={!f.requestedOn || !f.newDeliverBy}
        onClick={async () => {
          const body = { requestedOn: fromIstInput(f.requestedOn), newDeliverBy: fromIstInput(f.newDeliverBy), approved: f.approved === '' ? undefined : f.approved === 'yes', ldPercent: f.ldPercent === '' ? undefined : Number(f.ldPercent), note: f.note.trim() || undefined };
          const ok = await run(() => (ext ? api(`/orders/${o.id}/extensions/${ext.id}`, { method: 'PATCH', body }) : api(`/orders/${o.id}/extensions`, { body })), 'Extension Saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

function ConfirmOrder({ o, reload }: { o: Order; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    setError('');
    try { await api(`/orders/${o.id}/confirm`, { method: 'POST' }); announceSaved('Supply Order Confirmed'); reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <>
      <p className="hint">This order came from the old screens. Check its details, attach the order PDF, then confirm.</p>
      {error && <div className="alert bad">{error}</div>}
      <button type="button" className="btn pri" disabled={busy} onClick={go}>{busy && <span className="spin" />} Confirm supply order</button>
    </>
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
        {hits && !hits.length && <li className="muted">No Deliverables BOMs Found</li>}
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

function AtpSection({ o, reload, removeDoc, google, canva }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void>; google: 'sent' | 'error' | 'pending' | null; canva: string | null }) {
  const { can } = useAuth();
  const a = o.atp;
  // Opens with the delivery once the order is confirmed; stays editable until the invoice
  const open = ['DELIVERY', 'ATP', 'COMPLETED'].includes(o.stage);
  const editable = open && can('atp.edit');
  const [dlg, setDlg] = useState<'details' | 'files' | 'training' | null>(null);
  // The acceptance letter is the same document as the drone acceptance certificate
  const certs = o.documents.filter((d) => d.type === 'ATP_CERTIFICATE' || d.type === 'ACCEPTANCE_LETTER');
  const training = o.documents.filter((d) => d.type === 'TRAINING_SHEET');
  const { busy, error, run } = useRun(reload);
  const meeting = !!a?.at && !!a.location;
  const counts = a?.dronesTested != null && a?.dronesPassed != null;
  const done = !!a?.completedAt;
  const ready = o.stage === 'ATP' && !done && meeting && counts && certs.length > 0 && training.length > 0;
  const people = (l: string[] | undefined) => (l?.length ? l.join(', ') : 'Not Assigned');
  const title = done ? 'ATP Completed' : !meeting ? 'Schedule the Acceptance Test Procedure' : !counts ? 'Record Drones Tested and Passed' : !certs.length ? 'Attach the Drone Acceptance Certificate' : !training.length ? 'Attach the Training Attendance Sheet' : o.stage === 'ATP' ? 'Everything Is in: Complete the ATP' : 'Waiting for the delivery to be marked done';
  const facts: [string, React.ReactNode][] = [
    ['ATP Date & Time', a?.at ? fmtDateTime(a.at) : 'Not Scheduled'], ['Place', a?.location || 'Not Recorded'],
    ['Technical Team', people(a?.techTeam)], ['Sales Team', people(a?.salesTeam)],
    ['Drones Tested', a?.dronesTested ?? '—'], ['Drones Passed', a?.dronesPassed ?? '—'],
  ];
  return (
    <>
      <div className={`so-banner${!done && o.stage !== 'SUPPLY_ORDER' ? ' hl' : ''}`}>
        <div>
          <div className="bp-eyebrow">Tech + Sales{o.stage === 'DELIVERY' ? ' · alongside delivery' : ''}</div>
          <b>{title}</b>
          <span className="muted">{o.stage === 'SUPPLY_ORDER' ? 'Opens once the supply order is confirmed.' : done ? `Completed ${fmtDate(a!.completedAt!)}. Warranty starts from this date.` : 'Meeting details, attendees, quantities and the acceptance certificate.'}</span>
        </div>
        {google === 'sent' && <span className="tag good">In Google Calendar</span>}
        {google === 'error' && <span className="tag bad">Google Calendar: Not Sent</span>}
        <Status ok={done ? true : null} text={done ? 'Completed' : 'Pending'} />
        {editable && ready ? <button type="button" className="btn pri" disabled={busy} onClick={() => run(() => api(`/orders/${o.id}/atp/complete`, { method: 'POST' }), 'ATP Completed')}><IconCheck className="i" stroke={2} /> Mark ATP Complete</button>
          : editable && <button type="button" className="btn pri" onClick={() => setDlg('details')}>{meeting ? 'Edit ATP Details' : 'Enter ATP Details'}<Arr /></button>}
      </div>
      {error && <div className="alert bad" style={{ marginBottom: 12 }}>{error}</div>}
      {can('atp.edit') && <OfflineStrip orderId={o.id} reload={reload} />}

      <div className="so-ep">
        <Sec title="ATP Details" sub="Shared record for Technical and Sales"
          action={editable && meeting ? <button type="button" className="linkish" onClick={() => setDlg('details')}>Edit Details<Arr up /></button> : undefined}>
          <div className="so-grid two">{facts.map(([l, v]) => <div key={l} className="so-fact"><span>{l}</span><b>{v}</b></div>)}</div>
          {a?.failureNote && <div className="so-notice"><b>What Failed:</b> {a.failureNote}</div>}
          {!a?.at && <p className="hint">The group gets a calendar invite when the Google Calendar sync is on.</p>}
        </Sec>
        <div>
          <Sec title="Drone Acceptance Certificate" sub={<>Acceptance letter · required · {certs.length} attachment{certs.length === 1 ? '' : 's'}{canva && <> · <a className="linkish" href={canva} target="_blank" rel="noreferrer">Format in Canva<Arr up /></a></>}</>}
            action={editable ? <button type="button" className="btn sm" onClick={() => setDlg('files')}><IconPlus className="i" stroke={2} /> {certs.length ? 'Manage' : 'Attach Certificate'}</button> : undefined}>
            <div className="bp-tw">
              {certs.length ? certs.map((d) => (
                <div key={d.id} className="so-doc">
                  <span className="so-file">{(d.fileName.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</span>
                  <div><b>{d.title ?? d.fileName}</b><small className="bp-why">{d.uploadedBy?.name ?? '—'} · {fmtDateTime(d.uploadedAt)}</small></div>
                  <DocActions tender={o.tender} doc={d} />
                </div>
              )) : <div className="so-empty">No certificate attached yet.</div>}
            </div>
          </Sec>
          <Sec title="Training Attendance Sheet" sub={`Required · ${training.length} attachment${training.length === 1 ? '' : 's'}`}
            action={editable ? <button type="button" className="btn sm" onClick={() => setDlg('training')}><IconPlus className="i" stroke={2} /> {training.length ? 'Manage' : 'Attach Sheet'}</button> : undefined}>
            <div className="bp-tw">
              {training.length ? training.map((d) => (
                <div key={d.id} className="so-doc">
                  <span className="so-file">{(d.fileName.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</span>
                  <div><b>{d.title ?? d.fileName}</b><small className="bp-why">{d.uploadedBy?.name ?? '—'} · {fmtDateTime(d.uploadedAt)}</small></div>
                  <DocActions tender={o.tender} doc={d} />
                </div>
              )) : <div className="so-empty">No sheet attached yet.</div>}
            </div>
          </Sec>
        </div>
      </div>

      {a && (a.techTeam.length + a.salesTeam.length > 0) && (
        <Sec title="Aadhaar for Entry Pass" sub="Units ask for attendees' Aadhaar for gate passes. It comes from Employee documents.">
          <EntryPassTable bare supplyOrderId={o.id} people={[...a.techTeam.map((n) => ({ n, side: 'Tech' })), ...a.salesTeam.map((n) => ({ n, side: 'Sales' }))].map(({ n, side }) => ({
            name: n, side, userId: o.entryPass?.[n]?.userId ?? null, status: o.entryPass?.[n]?.status ?? 'UNKNOWN',
          }))} />
        </Sec>
      )}

      <div className="so-foot">
        <div>
          <b>{done ? '✓ ATP done' : 'ATP Completion Checklist'}</b>
          <span className="muted">
            {[meeting ? '✓ Meeting details' : 'Meeting Details Pending', counts ? '✓ Quantities recorded' : 'Recorded Quantities Pending', certs.length ? '✓ Certificate attached' : 'Certificate Pending', training.length ? '✓ Training sheet attached' : 'Training Sheet Pending',
              ...(o.stage === 'DELIVERY' ? ['Completes once the delivery is marked done'] : [])].join(' · ')}
          </span>
        </div>
        <Status ok={done ? true : null} text={done ? 'Completed' : 'Pending'} />
      </div>

      {dlg === 'details' && <AtpDialog o={o} reload={reload} onClose={() => setDlg(null)} />}
      {dlg === 'training' && <FilesDialog o={o} title="Training Attendance Sheet" type="TRAINING_SHEET" editable={editable} reload={reload} removeDoc={removeDoc} onClose={() => setDlg(null)} />}
      {dlg === 'files' && (
        <Dialog title="Drone Acceptance Certificate" onClose={() => setDlg(null)}>
          <AtpFiles o={o} editable={editable} canPhoto={editable} photos={false} reload={reload} removeDoc={removeDoc} />
        </Dialog>
      )}
    </>
  );
}

function AtpDialog({ o, reload, onClose }: { o: Order; reload: () => void; onClose: () => void }) {
  const employees = useEmployees();
  const tech = ofRole(employees, 'Tech');
  const sales = ofRole(employees, 'Sales');
  const a = o.atp;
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
        orderId: o.id, label: 'ATP Details', path: `/orders/${o.id}/atp`, method: 'PUT',
        json: {
          at: fromIstInput(when), location: place.trim(),
          techTeam: [...techIds.map(nameOf), ...techOthers], salesTeam: [...salesIds.map(nameOf), ...salesOthers],
          dronesTested: tested === '' ? undefined : Number(tested), dronesPassed: passed === '' ? undefined : Number(passed),
          failureNote: someFailed ? failure.trim() : undefined,
        },
      });
      if (r === 'sent') { announceSaved('ATP Saved'); reload(); } else announceSaved('ATP kept on this phone; it is sent when online');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="ATP Details" onClose={onClose}>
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
    </Dialog>
  );
}


// ───────────── Step 15 · CRAC and invoice (Accounts) ─────────────

function InvoiceSection({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const open = ['COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'].includes(o.stage);
  const editable = open && can('payment.edit');
  const inv = o.invoice;
  const [dlg, setDlg] = useState<'crac' | 'invoice' | 'cracdoc' | 'invoicedoc' | null>(null);
  const cracFiles = o.documents.filter((d) => d.type === 'CRAC_CERTIFICATE');
  const invFiles = o.documents.filter((d) => d.type === 'INVOICE_DOCUMENT');
  const expected = o.cracExpectedOn ?? o.cracDue;
  const done = !!o.cracOn && cracFiles.length > 0 && !!inv?.invoiceNo && !!inv?.invoiceDate && invFiles.length > 0;
  const next = !o.cracOn ? 'crac' : !cracFiles.length ? 'cracdoc' : !inv ? 'invoice' : !invFiles.length ? 'invoicedoc' : 'invoice';
  const pending = [!o.cracOn && 'Actual CRAC Date Pending', !cracFiles.length && 'CRAC Certificate Pending', !inv && 'Invoice Details Pending', !invFiles.length && 'Invoice PDF Pending'].filter(Boolean) as string[];
  const files = (list: TenderDocument[], key: 'cracdoc' | 'invoicedoc', label: string) => (
    <>
      <div className="so-sh" style={{ marginTop: 16 }}>
        <div><h2 style={{ fontSize: 13 }}>{label}</h2><p>{list.length} attachment{list.length === 1 ? '' : 's'}</p></div>
        {editable && <button type="button" className="btn sm" onClick={() => setDlg(key)}>{list.length ? 'Manage Files' : <><IconPlus className="i" stroke={2} /> Attach Files</>}</button>}
      </div>
      <div className="bp-tw">
        {list.length ? list.map((d) => (
          <div key={d.id} className="so-doc">
            <span className="so-file">{(d.fileName.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</span>
            <div><b>{d.title ?? d.fileName}</b><small className="bp-why">{d.size ? `${Math.max(1, Math.round(d.size / 1024))} KB · ` : ''}{d.uploadedBy?.name ?? '—'} · {fmtDateTime(d.uploadedAt)}</small></div>
            <DocActions tender={o.tender} doc={d} />
          </div>
        )) : <div className="so-empty">No files attached yet.</div>}
      </div>
    </>
  );
  const facts = (rows: [string, React.ReactNode][]) => <div className="so-grid two">{rows.map(([l, v]) => <div key={l} className="so-fact"><span>{l}</span><b>{v}</b></div>)}</div>;
  return (
    <>
      <div className={`so-banner${!done && open ? ' hl' : ''}`}>
        <div>
          <div className="bp-eyebrow">Accounts</div>
          <b>CRAC &amp; Invoice</b>
          <span className="muted">{open ? 'Acceptance record, invoicing and payment follow-up.' : 'Opens once the order is completed (ATP done).'}</span>
        </div>
        <Status ok={done ? true : null} text={done ? 'Completed' : 'Pending'} />
        {editable && <button type="button" className="btn pri" onClick={() => setDlg(next)}>{done ? 'Edit Invoice' : 'Next Action'}<Arr /></button>}
      </div>

      <div className="so-metrics">
        <div><label>Expected CRAC Date</label><strong className="sm">{expected ? fmtDate(expected) : '—'}</strong><small>{o.cracExpectedOn ? 'Planned' : expected ? 'ATP + 60 Days' : 'After ATP'}</small></div>
        <div><label>Actual CRAC Date</label><strong className="sm">{o.cracOn ? fmtDate(o.cracOn) : '—'}</strong><small>{o.cracOn ? 'Recorded' : 'Awaiting Acceptance'}</small></div>
        <div><label>Invoice Value</label><strong className="sm">{inv?.amount != null ? inr(inv.amount) : '—'}</strong><small>{inv?.amount != null ? 'Invoiced Amount' : o.orderValue ? `Order value ${inr(o.orderValue)}` : 'Not Recorded'}</small></div>
        <div><label>Expected Payment</label><strong className="sm">{inv?.expectedPaymentOn ? fmtDate(inv.expectedPaymentOn) : '—'}</strong><small>{inv?.expectedPaymentOn ? 'Reminder Date' : 'Not Scheduled'}</small></div>
      </div>

      <div className="so-two">
        <Sec title="Consignee Receipt & Acceptance (CRAC)" sub="The actual date is recorded separately from the expected date"
          action={editable ? <button type="button" className="btn sm" onClick={() => setDlg('crac')}>{o.cracOn || o.cracNumber || o.cracExpectedOn ? 'Edit' : 'Enter Details'}<Arr up /></button> : undefined}>
          {facts([['CRAC Number', o.cracNumber ? <span className="mono" key="n">{o.cracNumber}</span> : 'Not Recorded'], ['Actual CRAC Date', o.cracOn ? fmtDate(o.cracOn) : 'Not Received']])}
          {files(cracFiles, 'cracdoc', 'CRAC Certificate')}
        </Sec>
        <Sec title="Invoice Details" sub="Invoice and when payment is expected"
          action={editable ? <button type="button" className="btn sm" onClick={() => setDlg('invoice')}>{inv ? 'Edit' : 'Enter Details'}<Arr up /></button> : undefined}>
          {facts([['Invoice Number', inv?.invoiceNo ? <span className="mono" key="i">{inv.invoiceNo}</span> : 'Not Recorded'], ['Invoice Date', inv ? fmtDate(inv.invoiceDate) : 'Not Recorded']])}
          {files(invFiles, 'invoicedoc', 'Invoice PDF')}
        </Sec>
      </div>

      <div className="so-foot">
        <div><b>{done ? '✓ CRAC & Invoice completed' : 'Completion Checklist'}</b><span className="muted">{done ? 'Acceptance and invoice records complete.' : pending.join(' · ')}</span></div>
        <Status ok={done ? true : null} text={done ? 'Completed' : 'Pending'} />
      </div>

      {dlg === 'crac' && <CracDialog o={o} reload={reload} onClose={() => setDlg(null)} />}
      {dlg === 'invoice' && <InvoiceDialog o={o} reload={reload} onClose={() => setDlg(null)} />}
      {dlg === 'cracdoc' && <FilesDialog o={o} title="CRAC Certificate" type="CRAC_CERTIFICATE" editable={editable} reload={reload} removeDoc={removeDoc} onClose={() => setDlg(null)} />}
      {dlg === 'invoicedoc' && <FilesDialog o={o} title="Invoice PDF" type="INVOICE_DOCUMENT" editable={editable} reload={reload} removeDoc={removeDoc} onClose={() => setDlg(null)} />}
    </>
  );
}

function CracDialog({ o, reload, onClose }: { o: Order; reload: () => void; onClose: () => void }) {
  const [f, setF] = useState({
    expectedOn: toIstInput(o.cracExpectedOn ?? o.cracDue ?? null, 'date'), actualOn: toIstInput(o.cracOn ?? null, 'date'), number: o.cracNumber ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  const future = !!f.actualOn && f.actualOn > toIstInput(new Date().toISOString(), 'date');
  return (
    <Dialog title="CRAC Details" onClose={onClose}>
      <div className="form">
        <Field label="Expected CRAC date" type="date" value={f.expectedOn} onChange={set('expectedOn')} hint="Planning date; the buyer usually issues it within 60 days of the ATP." />
        <Field label="Actual CRAC date" type="date" value={f.actualOn} onChange={set('actualOn')} error={future ? 'Cannot Be in the Future' : ''} hint="Leave empty until the buyer issues the CRAC." />
        <Field label="CRAC number" value={f.number} onChange={set('number')} maxLength={80} placeholder="Certificate reference" />
      </div>
      <Footer error={error} busy={busy} label="Save CRAC" disabled={future}
        onClick={async () => { if (await run(() => api(`/orders/${o.id}/crac`, { method: 'PUT', body: { expectedOn: fromIstInput(f.expectedOn), actualOn: fromIstInput(f.actualOn), number: f.number.trim() || undefined } }), 'CRAC Saved')) onClose(); }} />
    </Dialog>
  );
}

function InvoiceDialog({ o, reload, onClose }: { o: Order; reload: () => void; onClose: () => void }) {
  const inv = o.invoice;
  const [f, setF] = useState({
    invoiceNo: inv?.invoiceNo ?? '', invoiceDate: toIstInput(inv?.invoiceDate ?? null, 'date'),
    amount: inv?.amount != null ? String(Number(inv.amount)) : '', expectedPaymentOn: toIstInput(inv?.expectedPaymentOn ?? null, 'date'),
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const { busy, error, run } = useRun(reload);
  const payErr = f.expectedPaymentOn && f.invoiceDate && f.expectedPaymentOn < f.invoiceDate ? 'Cannot Be Before the Invoice Date' : '';
  return (
    <Dialog title="Invoice Details" onClose={onClose}>
      <div className="form">
        <Field label="Invoice number" required value={f.invoiceNo} onChange={set('invoiceNo')} maxLength={60} />
        <Field label="Invoice date" required type="date" value={f.invoiceDate} onChange={set('invoiceDate')} />
        <Field label="Invoice amount (₹)" type="number" min={1} value={f.amount} onChange={set('amount')} error={f.amount ? amountError(f.amount) : ''} hint={o.orderValue ? `Order value ${inr(o.orderValue)}` : undefined} />
        <Field label="Payment expected on" type="date" value={f.expectedPaymentOn} onChange={set('expectedPaymentOn')} error={payErr} hint="You get a reminder that day." />
      </div>
      <Footer error={error} busy={busy} label="Save invoice" disabled={!f.invoiceNo.trim() || !f.invoiceDate || !!payErr || (!!f.amount && !!amountError(f.amount))}
        onClick={async () => {
          const ok = await run(() => api(`/orders/${o.id}/invoice`, { method: 'PUT', body: {
            invoiceNo: f.invoiceNo.trim(), invoiceDate: fromIstInput(f.invoiceDate), expectedPaymentOn: fromIstInput(f.expectedPaymentOn), amount: f.amount ? Number(f.amount) : undefined,
          } }), 'Invoice Saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

// ───────────── Step 16 · Payment (with deductions) ─────────────

const DED_LABEL = { TDS: 'TDS', GST_TDS: 'GST TDS', LD: 'Liquidated Damages (LD)', OTHER: 'Other Deduction' } as const;
type DedType = keyof typeof DED_LABEL;
const num = (v: string | number | null | undefined) => (v == null || v === '' ? 0 : Number(v));

/** Step 16 · Payment Received: several bank credits against the invoice, each with deductions under review or accepted. */
function PaymentSection({ o, reload, removeDoc }: { o: Order; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void> }) {
  const { can } = useAuth();
  const open = o.stage === 'INVOICED' || o.stage === 'PAYMENT_RECEIVED';
  const editable = open && can('payment.edit');
  const st = o.settlement;
  const total = o.invoiceTotal;
  const [form, setForm] = useState<PaymentRec | 'new' | null>(null);
  const [view, setView] = useState<PaymentRec | null>(null);
  const { busy, error, run } = useRun(reload);
  if (!st) return <div className="so-empty">Payment details are visible to Accounts only.</div>;
  const done = st.settled;
  const part = st.cash + st.accepted > 0;
  const accepted = (p: PaymentRec) => (p.deductions ?? []).filter((d) => d.status === 'ACCEPTED').reduce((n, d) => n + num(d.amount), 0);
  const deds = o.payments.flatMap((p) => (p.deductions ?? []).map((d) => ({ ...d, ref: p.bankRef ?? '', p })));
  const pct = total ? Math.min(100, ((st.cash + st.accepted) / total) * 100) : 0;
  return (
    <>
      <div className={`so-banner${!done ? ' hl' : ''}`}>
        <div>
          <div className="bp-eyebrow">Accounts</div>
          <b>Payment Received</b>
          <span className="muted">{!open ? 'Opens once the invoice is recorded.' : `Invoice ${o.invoice?.invoiceNo ?? ''}${o.invoice?.expectedPaymentOn ? ` · expected ${fmtDate(o.invoice.expectedPaymentOn)}` : ''}`}</span>
        </div>
        <span className={`tag ${done ? 'good' : part ? 'warn' : ''}`}>{done ? '✓ Fully settled' : part ? '● Partially settled' : '● Awaiting payment'}</span>
        {editable && <button type="button" className="btn pri" disabled={done} onClick={() => setForm('new')}><IconPlus className="i" stroke={2} /> Record Payment</button>}
      </div>

      <div className="so-metrics">
        <div><label>Invoice Amount</label><strong className="sm">{total != null ? inr(total) : '—'}</strong><small>{o.invoice?.amount != null ? 'Invoiced Amount' : 'Order Value (No Invoice Amount)'}</small></div>
        <div><label>Amount Received</label><strong className="sm" style={{ color: '#26734D' }}>{inr(st.cash)}</strong><small>{o.payments.length} bank receipt{o.payments.length === 1 ? '' : 's'}</small></div>
        <div><label>Accepted Deductions</label><strong className="sm">{inr(st.accepted)}</strong><small>{inr(st.pending)} pending review</small></div>
        <div>
          <label>Outstanding Balance</label><strong className="sm" style={done ? { color: '#26734D' } : undefined}>{st.balance != null ? inr(Math.max(0, st.balance)) : '—'}</strong>
          <span className="so-prog" aria-hidden><i className="d" style={{ width: `${total ? Math.min(100, (st.cash / total) * 100) : 0}%` }} /><i style={{ width: `${total ? Math.min(100, (st.accepted / total) * 100) : 0}%`, background: '#9CA4AD' }} /></span>
          <small>{pct.toFixed(1)}% settled</small>
        </div>
      </div>

      <Sec title="Payment Records" sub="Each bank credit and its deductions" action={<span className="muted" style={{ fontSize: 12 }}>{o.payments.length} record{o.payments.length === 1 ? '' : 's'}</span>}>
        <div className="bp-tw">
          <table className="bp-table">
            <thead><tr><th>Receipt</th><th>Bank Credit Date</th><th>Bank Reference (UTR)</th><th className="r">Amount Received</th><th className="r">Accepted Deductions</th><th className="r">Total Settled</th><th className="r">Action</th></tr></thead>
            <tbody>
              {o.payments.length ? o.payments.map((p, i) => (
                <tr key={p.id} className="click" onClick={() => setView(p)}>
                  <td><b>Receipt {String(i + 1).padStart(2, '0')}</b><small className="bp-why">{p.recordedBy?.name ?? ''}</small></td>
                  <td>{fmtDate(p.receivedOn)}</td><td className="mono">{p.bankRef}</td>
                  <td className="r">{inr(num(p.amount))}</td><td className="r">{inr(accepted(p))}</td><td className="r"><b>{inr(num(p.amount) + accepted(p))}</b></td>
                  <td className="r"><button type="button" className="linkish" onClick={(e) => { e.stopPropagation(); setView(p); }}>View Record<Arr up /></button></td>
                </tr>
              )) : <tr><td colSpan={7} className="so-empty"><b style={{ display: 'block', color: 'var(--text)' }}>No Payments Recorded</b>{editable ? 'Record the first bank credit with “Record payment”.' : ''}</td></tr>}
            </tbody>
          </table>
        </div>
      </Sec>

      <div className="so-ep">
        <Sec title="Deductions" sub="Itemised adjustments against the payment records" action={<span className="muted" style={{ fontSize: 12 }}>{deds.length} item{deds.length === 1 ? '' : 's'}</span>}>
          <div className="bp-tw">
            <table className="bp-table">
              <thead><tr><th>Deduction Type</th><th>Bank Reference</th><th>Status</th><th className="r">Amount</th>{editable && <th className="r">Action</th>}</tr></thead>
              <tbody>
                {deds.length ? deds.map((d) => (
                  <tr key={d.id}>
                    <td>{DED_LABEL[d.type] ?? d.type}{d.note && <small className="bp-why">{d.note}</small>}</td>
                    <td className="mono">{d.ref}</td>
                    <td><Status ok={d.status === 'ACCEPTED' ? true : null} text={d.status === 'ACCEPTED' ? 'Accepted' : 'Pending Review'} /></td>
                    <td className="r">{inr(num(d.amount))}</td>
                    {editable && <td className="r"><button type="button" className="linkish" disabled={busy}
                      onClick={() => run(() => api(`/orders/${o.id}/deductions/${d.id}`, { method: 'PATCH', body: { status: d.status === 'ACCEPTED' ? 'PENDING' : 'ACCEPTED' } }), d.status === 'ACCEPTED' ? 'Back to Review' : 'Deduction Accepted')}>
                      {d.status === 'ACCEPTED' ? 'Undo' : 'Accept'}</button></td>}
                  </tr>
                )) : <tr><td colSpan={editable ? 5 : 4} className="so-empty">No deductions recorded.</td></tr>}
              </tbody>
            </table>
          </div>
          {error && <div className="alert bad" style={{ marginTop: 8 }}>{error}</div>}
        </Sec>
        <Sec title="Settlement Summary">
          <div className="bp-tw so-sum">
            <div><span className="muted">Invoice Amount</span><b>{total != null ? inr(total) : '—'}</b></div>
            <div><span className="muted">Bank Credits</span><b style={{ color: '#26734D' }}>− {inr(st.cash)}</b></div>
            <div><span className="muted">Accepted Deductions</span><b>− {inr(st.accepted)}</b></div>
            <div><b>Outstanding Balance</b><b style={done ? { color: '#26734D' } : undefined}>{st.balance != null ? inr(Math.max(0, st.balance)) : '—'}</b></div>
          </div>
          <p className="hint">Deductions under review don&apos;t reduce the balance. Check each one before accepting it.</p>
        </Sec>
      </div>

      {form && <PaymentDialog o={o} rec={form === 'new' ? null : form} reload={reload} onClose={() => setForm(null)} />}
      {view && <PaymentView o={o} rec={view} index={o.payments.findIndex((x) => x.id === view.id)} editable={editable} removeDoc={removeDoc} reload={reload}
        onClose={() => setView(null)} onEdit={() => { setForm(view); setView(null); }} />}
    </>
  );
}

function PaymentView({ o, rec, index, editable, removeDoc, reload, onClose, onEdit }: {
  o: Order; rec: PaymentRec; index: number; editable: boolean; removeDoc: (d: TenderDocument) => Promise<void>; reload: () => void; onClose: () => void; onEdit: () => void;
}) {
  const docs = o.documents.filter((d) => d.type === 'PAYMENT_DOCUMENT' && (rec.docIds ?? []).includes(d.id));
  const accepted = (rec.deductions ?? []).filter((d) => d.status === 'ACCEPTED').reduce((n, d) => n + num(d.amount), 0);
  return (
    <Dialog title={`Receipt ${String(index + 1).padStart(2, '0')}`} onClose={onClose}>
      <div className="so-grid two" style={{ marginBottom: 14 }}>
        <div className="so-fact"><span>Bank Credit Date</span><b>{fmtDate(rec.receivedOn)}</b></div>
        <div className="so-fact"><span>UTR</span><b className="mono">{rec.bankRef}</b></div>
        <div className="so-fact"><span>Amount Received</span><b style={{ color: '#26734D' }}>{inr(num(rec.amount))}</b></div>
        <div className="so-fact"><span>Accepted Deductions</span><b>{inr(accepted)}</b></div>
      </div>
      <h3 className="sub">Deductions</h3>
      {(rec.deductions ?? []).length ? (
        <div className="bp-tw so-sum">{(rec.deductions ?? []).map((d) => (
          <div key={d.id}><span>{DED_LABEL[d.type] ?? d.type}<small className="bp-why">{d.status === 'ACCEPTED' ? 'Accepted' : 'Pending Review'}{d.note ? ` · ${d.note}` : ''}</small></span><b>{inr(num(d.amount))}</b></div>
        ))}</div>
      ) : <p className="muted" style={{ fontSize: 12.5 }}>None recorded.</p>}
      <h3 className="sub" style={{ marginTop: 16 }}>Supporting Documents</h3>
      <DocList tender={o.tender} docs={docs} canRemove={editable} onRemove={removeDoc} onChanged={reload} empty="None attached" />
      {editable && <div style={{ marginTop: 10 }}><DocUploader tender={o.tender} type="PAYMENT_DOCUMENT" endpoint={`/orders/${o.id}/documents`} fields={{ paymentId: rec.id }} label="Attach bank advice or deduction proof" onDone={reload} /></div>}
      <div className="row end" style={{ marginTop: 16 }}>
        <button type="button" className="btn" onClick={onClose}>Done</button>
        {editable && <button type="button" className="btn pri" onClick={onEdit}>Correct Record</button>}
      </div>
    </Dialog>
  );
}

function PaymentDialog({ o, rec, reload, onClose }: { o: Order; rec: PaymentRec | null; reload: () => void; onClose: () => void }) {
  const today = toIstInput(new Date().toISOString(), 'date');
  const [f, setF] = useState({ receivedOn: toIstInput(rec?.receivedOn ?? null, 'date'), bankRef: rec?.bankRef ?? '', amount: rec?.amount != null ? String(num(rec.amount)) : '' });
  const [ded, setDed] = useState<{ type: DedType; amount: string; status: 'PENDING' | 'ACCEPTED'; note: string }[]>(
    (rec?.deductions ?? []).map((d) => ({ type: d.type, amount: String(num(d.amount)), status: d.status, note: d.note ?? '' })));
  const { busy, error, run } = useRun(reload);
  const total = o.invoiceTotal;
  // Balance before this record: other receipts only
  const others = o.payments.filter((p) => p.id !== rec?.id);
  const before = total == null ? null : total - others.reduce((n, p) => n + num(p.amount) + (p.deductions ?? []).filter((d) => d.status === 'ACCEPTED').reduce((m, d) => m + num(d.amount), 0), 0);
  const cash = num(f.amount);
  const acc = ded.filter((d) => d.status === 'ACCEPTED').reduce((n, d) => n + num(d.amount), 0);
  const pend = ded.filter((d) => d.status === 'PENDING').reduce((n, d) => n + num(d.amount), 0);
  const left = before == null ? null : before - cash - acc;
  const utrOk = /^[A-Za-z0-9/-]{6,40}$/.test(f.bankRef.trim());
  const dup = others.some((p) => (p.bankRef ?? '').toUpperCase() === f.bankRef.trim().toUpperCase());
  const over = before != null && cash + acc + pend > before + 1;
  const bad = !f.receivedOn || f.receivedOn > today || !utrOk || dup || !(cash > 0) || ded.some((d) => !(num(d.amount) > 0)) || over;
  const setD = (i: number, k: keyof (typeof ded)[number], v: string) => setDed(ded.map((d, j) => (j === i ? { ...d, [k]: v } : d)));
  return (
    <Dialog title={rec ? 'Correct Payment Record' : 'Record Payment'} onClose={onClose}>
      <div className="bp-tw so-sum" style={{ marginBottom: 14 }}>
        <div><span>Invoice Amount</span><b>{total != null ? inr(total) : '—'}</b></div>
        <div><span>Outstanding Before This Record</span><b>{before != null ? inr(Math.max(0, before)) : '—'}</b></div>
      </div>
      <div className="form">
        <Field label="Bank credit date" required type="date" value={f.receivedOn} onChange={(v) => setF({ ...f, receivedOn: v })} error={f.receivedOn > today ? 'Cannot Be in the Future' : ''} />
        <Field label="Bank reference (UTR)" required value={f.bankRef} onChange={(v) => setF({ ...f, bankRef: v })} maxLength={40}
          error={dup ? 'Already Recorded on This Order' : f.bankRef && !utrOk ? '6 to 40 letters and digits' : ''} />
        <Field label="Amount received (₹)" required type="number" min={1} value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
      </div>
      <div className="so-sh" style={{ marginTop: 8 }}>
        <div><h2 style={{ fontSize: 14 }}>Deductions <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>· Optional</span></h2><p>Each deduction and whether it has been checked.</p></div>
        <button type="button" className="btn sm" onClick={() => setDed([...ded, { type: 'TDS', amount: '', status: 'PENDING', note: '' }])}><IconPlus className="i" stroke={2} /> Add Deduction</button>
      </div>
      {ded.length ? ded.map((d, i) => (
        <div key={i} className="so-ded">
          <select aria-label="Deduction type" value={d.type} onChange={(e) => setD(i, 'type', e.target.value)}>{Object.entries(DED_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <input aria-label="Deduction amount" type="number" min={1} placeholder="Amount (₹)" value={d.amount} onChange={(e) => setD(i, 'amount', e.target.value)} />
          <select aria-label="Deduction status" value={d.status} onChange={(e) => setD(i, 'status', e.target.value)}><option value="PENDING">Pending Review</option><option value="ACCEPTED">Accepted</option></select>
          <button type="button" className="btn ghost sm" aria-label="Remove deduction" onClick={() => setDed(ded.filter((_, j) => j !== i))}><IconX className="i" stroke={1.8} /></button>
          <input className="note" aria-label="Remarks" placeholder="Remarks / reference (optional)" maxLength={300} value={d.note} onChange={(e) => setD(i, 'note', e.target.value)} />
        </div>
      )) : <p className="muted" style={{ fontSize: 12.5 }}>No deductions added.</p>}
      <div className="bp-tw so-sum" style={{ margin: '14px 0' }}>
        <div><span>Bank Credit</span><b>{inr(cash)}</b></div>
        <div><span>Accepted Deductions</span><b>{inr(acc)}</b></div>
        <div><span>Pending Review (Not Settled)</span><b>{inr(pend)}</b></div>
        <div><b>Remaining Balance After Saving</b><b style={{ color: left != null && left < -1 ? '#BB303D' : left != null && Math.abs(left) < 1 ? '#26734D' : undefined }}>{left != null ? inr(left) : '—'}</b></div>
      </div>
      {over && <div className="alert bad">The bank credit and deductions come to more than the outstanding balance.</div>}
      <p className="hint">Attach bank advice or deduction proof from the saved record.</p>
      <Footer error={error} busy={busy} label={rec ? 'Save Correction' : 'Record Payment'} disabled={bad}
        onClick={async () => {
          const body = { receivedOn: fromIstInput(f.receivedOn), bankRef: f.bankRef.trim(), amount: cash, deductions: ded.map((d) => ({ type: d.type, amount: num(d.amount), status: d.status, note: d.note.trim() || undefined })) };
          const ok = await run(() => (rec ? api(`/orders/${o.id}/payments/${rec.id}`, { method: 'PUT', body }) : api(`/orders/${o.id}/payment`, { body })), rec ? 'Payment Corrected' : 'Payment Recorded');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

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
      announceSaved('Order Details Saved');
      onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog title="Edit supply order" onClose={onClose}>
      <div className="form">
        <Field label="Order number" required value={f.orderNo} onChange={set('orderNo')} maxLength={100} />
        <Field label="Order date" required type="date" value={f.orderDate} onChange={set('orderDate')} />
        <Field label="Days to deliver" required type="number" min={1} value={f.days} onChange={set('days')} error={rangeError(f.days, 1, 3650)} />
        <div className="field"><label>Deliver By</label><div className="calc">{by ? fmtDate(by) : '—'}{by && t != null && <span className="hint"> · dispatch by {fmtDate(addDaysIst(by, -t))}</span>}</div></div>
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

