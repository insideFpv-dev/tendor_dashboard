'use client';

import { IconCheck, IconExternalLink, IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LinesEditor } from '@/components/AddOrder';
import { DocList, DocUploader } from '@/components/Documents';
import { PeoplePicker } from '@/components/PeoplePicker';
import { announceSaved, Dialog, Fact, Field, Footer, ofRole, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useIntegrations, transitFor } from '@/lib/integrations';
import { addDaysIst, fmtDate, fmtDateTime, fromIstInput, toIstInput } from '@/lib/ist';
import { amountError, placeError, rangeError } from '@/lib/rules';
import { inr, ORDER_PILL, ORDER_STAGES, type DeliveryLine, type Employee, type Order, type TenderDocument } from '@/lib/types';

const STAGE_INDEX = Object.fromEntries(ORDER_STAGES.map((s, i) => [s.id, i]));

/** One supply order (steps 11–14): delivery, ATP and payment. */
export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const { data: o, error, reload } = useLoad<Order>(`/orders/${id}`);
  const info = useIntegrations();
  const [editing, setEditing] = useState(false);

  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!o) return <div className="muted"><span className="spin" /> Loading order…</div>;

  const at = STAGE_INDEX[o.stage] ?? 0;
  const docs = (type: TenderDocument['type']) => o.documents.filter((d) => d.type === type);
  const removeDoc = async (d: TenderDocument) => { await api(`/orders/${o.id}/documents/${d.id}`, { method: 'DELETE' }); };
  const atpEvent = o.calendarEvents.find((e) => e.kind === 'ATP');
  const early = o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY';

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/orders">Supply orders</Link> / <span className="mono">{o.orderNo ?? 'New order'}</span></div>
          <h1>{o.tender.customerName ?? `${o.tender.itemCategory} × ${o.tender.quantity ?? '—'}`}</h1>
          <p>{o.tender.itemCategory} × {o.tender.quantity ?? '—'} · {[o.deliveryCity, o.deliveryState].filter(Boolean).join(', ') || 'delivery place not set'}{o.tender.owner ? ` · Owner: ${o.tender.owner.name}` : ''}</p>
        </div>
        <div className="row">
          <span className={ORDER_PILL[o.stage]}>{o.stageLabel}</span>
          {early && can('supply_orders.edit') && <button type="button" className="btn" onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> Edit order</button>}
        </div>
      </div>

      <ol className="stagebar" aria-label="Order stages">
        {ORDER_STAGES.map((s, i) => (
          <li key={s.id} className={i < at || o.stage === 'PAYMENT_RECEIVED' ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
            <span className="dot">{i < at || o.stage === 'PAYMENT_RECEIVED' ? <IconCheck size={13} stroke={3} /> : i + 1}</span>{s.label}
          </li>
        ))}
      </ol>

      <div className="g g3">
        <div className="card">
          <h2>Supply Order <small>Step 11</small></h2>
          <dl className="facts">
            <Fact t="Order no." v={<span className="mono">{o.orderNo}</span>} />
            <Fact t="Order date" v={fmtDate(o.orderDate)} />
            <Fact t="Days to deliver" v={o.daysToDeliver} />
            <Fact t="Deliver at site by" v={<>{fmtDate(o.deliverBy)}{early && o.deliverByDays != null && <span className={`sub-line ${o.deliverByDays < 0 ? 'red' : o.deliverByDays <= 7 ? 'amber' : ''}`}>{o.deliverByDays < 0 ? `${-o.deliverByDays} days late` : `${o.deliverByDays} days left`}</span>}</>} />
            <Fact t="Dispatch from Surat by" v={o.dispatchBy ? <>{fmtDate(o.dispatchBy)}<span className="sub-line">{o.transitDays} days transit</span></> : 'Place not in the transit table'} />
            <Fact t="Final BOM" v={o.erpBomName ? (o.erpLink ? <a href={o.erpLink} target="_blank" rel="noreferrer" className="mono">{o.erpBomName} <IconExternalLink size={13} /></a> : <span className="mono">{o.erpBomName}</span>) : null} />
          </dl>
          {o.erpError && <div className="alert warn" style={{ marginTop: 10 }}>Bid no. and customer were not written to ERPNext: {o.erpError}</div>}
        </div>
        <div className="card">
          <h2>From Tender</h2>
          <dl className="facts">
            <Fact t="Bid no." v={<Link className="mono" href={`/tenders/${o.tender.id}`}>{o.tender.bidNo}</Link>} />
            <Fact t="Item × quantity" v={`${o.tender.itemCategory ?? '—'} × ${o.tender.quantity ?? '—'}`} />
            {o.tender.customerAddress && <Fact t="Customer address" v={o.tender.customerAddress} />}
            {o.orderValue && <Fact t="Order value (our final price)" v={inr(o.orderValue)} />}
          </dl>
        </div>
        <div className="card">
          <h2>Next</h2>
          <p style={{ margin: 0 }}><b className="ink">{o.next.who}:</b> {o.next.text}</p>
          {o.stage === 'SUPPLY_ORDER' && can('supply_orders.edit') && <ConfirmOrder o={o} reload={reload} />}
        </div>
      </div>

      {(o.stage === 'SUPPLY_ORDER' || docs('ORDER_DOCUMENT').length > 0) && (
        <div className="card">
          <h2>Supply Order Documents</h2>
          <DocList tender={o.tender} docs={docs('ORDER_DOCUMENT')} canRemove={early && can('supply_orders.edit') && docs('ORDER_DOCUMENT').length > 1} onRemove={removeDoc} onChanged={reload} empty="No order PDF yet" />
          {early && can('supply_orders.edit') && <div style={{ marginTop: 10 }}><DocUploader tender={o.tender} type="ORDER_DOCUMENT" endpoint={`/orders/${o.id}/documents`} label="Attach the order PDF or an amendment" onDone={reload} /></div>}
        </div>
      )}

      {can('delivery.view') && <DeliverySection o={o} reload={reload} removeDoc={removeDoc} canva={info?.canvaAcceptanceTemplateUrl ?? null} erpOn={!!info?.erp.enabled && !!info?.erp.configured} />}
      {can('atp.view') && <AtpSection o={o} reload={reload} removeDoc={removeDoc} google={info?.calendar.on ? (atpEvent?.syncError ? 'error' : atpEvent?.googleEventId ? 'sent' : 'pending') : null} />}
      {can('payment.view') && <PaymentSection o={o} reload={reload} />}

      {editing && <EditOrder o={o} transit={(c, s) => transitFor(info, c, s)} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </>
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

// ───────────── Step 12 · Delivery ─────────────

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
    { type: 'DELIVERY_CHALLAN', label: 'Delivery challan' },
    { type: 'ACCEPTANCE_LETTER', label: 'Acceptance letter', extra: canva ? <a className="btn sm" href={canva} target="_blank" rel="noreferrer">Open format in Canva <IconExternalLink size={13} /></a> : null },
    { type: 'TRAINING_SHEET', label: 'Training attendance sheet' },
  ];

  return (
    <div className={`card stepcard ${open && o.stage === 'DELIVERY' ? 'now' : o.delivery?.doneAt ? 'done' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 12 · Sales</div><h2 style={{ margin: '2px 0 0' }}>Delivery</h2></div>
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

// ───────────── Step 13 · ATP ─────────────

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!employees.length) return;
    const t = split(a?.techTeam ?? [], employees); setTechIds(t.ids); setTechOthers(t.others);
    const s = split(a?.salesTeam ?? [], employees); setSalesIds(s.ids); setSalesOthers(s.others);
  }, [employees, a]);
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? '';
  const countsErr = tested !== '' && passed !== '' && Number(passed) > Number(tested) ? 'Drones passed can’t be more than drones tested' : '';

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api(`/orders/${o.id}/atp`, {
        method: 'PUT',
        body: {
          at: fromIstInput(when), location: place.trim(),
          techTeam: [...techIds.map(nameOf), ...techOthers], salesTeam: [...salesIds.map(nameOf), ...salesOthers],
          dronesTested: tested === '' ? undefined : Number(tested), dronesPassed: passed === '' ? undefined : Number(passed),
        },
      });
      announceSaved('ATP saved');
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`card stepcard ${open ? 'now' : a?.completedAt ? 'done' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 13 · Tech + Sales</div><h2 style={{ margin: '2px 0 0' }}>ATP</h2></div>
        <div className="row">
          {google === 'sent' && <span className="tag good">In Google Calendar</span>}
          {google === 'error' && <span className="tag bad">Google Calendar: not sent</span>}
          {a?.completedAt ? <span className="pill p-good">Completed {fmtDate(a.completedAt)}</span> : <span className="pill p-info">{open ? 'Now' : 'Locked'}</span>}
        </div>
      </div>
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
          </div>
          <Footer error={error} busy={busy} label="Save ATP" note={a?.at ? undefined : 'The group gets a calendar invite when the Google Calendar sync is on.'}
            disabled={!when || !place.trim() || !!placeError(place) || !!countsErr || techIds.length + techOthers.length + salesIds.length + salesOthers.length === 0}
            onClick={save} />
        </>
      ) : a?.at ? (
        <dl className="facts">
          <Fact t="Date and time" v={fmtDateTime(a.at)} />
          <Fact t="Place" v={a.location} />
          <Fact t="Tech team" v={a.techTeam.join(', ')} />
          <Fact t="Sales team" v={a.salesTeam.join(', ')} />
          <Fact t="Drones tested · passed" v={a.dronesTested != null ? `${a.dronesTested} · ${a.dronesPassed ?? '—'}` : null} />
        </dl>
      ) : null}

      {(open || o.documents.some((d) => d.type === 'ATP_CERTIFICATE')) && (
        <>
          <h3 className="sub" style={{ marginTop: 18 }}>Drone acceptance certificate</h3>
          <DocList tender={o.tender} docs={o.documents.filter((d) => d.type === 'ATP_CERTIFICATE')} canRemove={editable} onRemove={removeDoc} onChanged={reload} empty="Not attached yet" />
          {editable && <div style={{ marginTop: 10 }}><DocUploader tender={o.tender} type="ATP_CERTIFICATE" endpoint={`/orders/${o.id}/documents`} label="Attach the drone acceptance certificate" onDone={reload} /></div>}
          {open && <p className="hint">{o.atpMissing.length ? `Completed once these are in: ${o.atpMissing.join(', ')}.` : ''}</p>}
        </>
      )}
    </div>
  );
}

// ───────────── Step 14 · Payment ─────────────

function PaymentSection({ o, reload }: { o: Order; reload: () => void }) {
  const { can } = useAuth();
  const [on, setOn] = useState('');
  const [amount, setAmount] = useState(o.orderValue ?? '');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = o.stage === 'COMPLETED';
  const refErr = ref && !/^[A-Za-z0-9/-]{6,40}$/.test(ref.trim()) ? 'Bank reference (UTR): 6 to 40 letters and digits' : '';
  async function save() {
    setBusy(true);
    setError('');
    try { await api(`/orders/${o.id}/payment`, { body: { receivedOn: fromIstInput(on), amount: Number(amount), bankRef: ref.trim() } }); announceSaved('Payment recorded'); reload(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className={`card stepcard ${open ? 'now' : o.payment ? 'done' : ''}`}>
      <div className="stepcard-h">
        <div><div className="eyebrow">Step 14 · Accounts</div><h2 style={{ margin: '2px 0 0' }}>Payment Received</h2></div>
        {o.payment ? <span className="pill p-good">Paid {fmtDate(o.payment.receivedOn)}</span> : <span className="pill p-info">{open ? 'Now' : 'Locked'}</span>}
      </div>
      {o.payment ? (
        <dl className="facts">
          <Fact t="Date received in the bank" v={fmtDate(o.payment.receivedOn)} />
          {o.payment.amount && <Fact t="Amount" v={inr(o.payment.amount)} />}
          {o.payment.bankRef && <Fact t="Bank reference (UTR)" v={<span className="mono">{o.payment.bankRef}</span>} />}
          {o.payment.recordedBy && <Fact t="Recorded by" v={o.payment.recordedBy.name} />}
        </dl>
      ) : open && can('payment.edit') ? (
        <>
          <div className="form">
            <Field label="Date the money reached the bank" required type="date" value={on} onChange={setOn} />
            <Field label="Amount (₹)" required type="number" inputMode="numeric" min={1} value={amount} onChange={setAmount} error={amountError(amount)} hint={o.orderValue ? `Order value ${inr(o.orderValue)}` : undefined} />
            <Field label="Bank reference (UTR)" required value={ref} onChange={setRef} error={refErr} maxLength={40} />
          </div>
          <Footer error={error} busy={busy} label="Record payment" disabled={!on || !amount || !!amountError(amount) || !ref.trim() || !!refErr} onClick={save} />
        </>
      ) : <p className="muted" style={{ margin: 0 }}>{open ? 'Waiting for Accounts.' : 'Opens once the order is completed (ATP certificate attached).'}</p>}
    </div>
  );
}

// ───────────── Edit order details ─────────────

function EditOrder({ o, transit, onClose, onSaved }: { o: Order; transit: (city: string, state: string) => number | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ orderNo: o.orderNo ?? '', orderDate: toIstInput(o.orderDate, 'date'), days: String(o.daysToDeliver), city: o.deliveryCity ?? '', state: o.deliveryState ?? '' });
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
      await api(`/orders/${o.id}`, { method: 'PATCH', body: { orderNo: f.orderNo.trim(), orderDate: date, daysToDeliver: Number(f.days), deliveryCity: f.city.trim() || undefined, deliveryState: f.state.trim() || undefined } });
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
      </div>
      {error && <div className="alert bad" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || !f.orderNo.trim() || !date || !(Number(f.days) > 0)} onClick={save}>{busy && <span className="spin" />} Save</button>
      </div>
    </Dialog>
  );
}

