'use client';

import { IconCheck, IconPlus, IconTrash } from '@tabler/icons-react';
import { Fragment, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { inr, type Employee, type Tender, type TenderStatus } from '@/lib/types';

type PanelProps = { tender: Tender; onDone: () => void };

/** Which panel appears at each status, and the permission needed to see it. */
const PANELS: Partial<Record<TenderStatus, { permission: string; stage: string; title: string; notifies: string; Panel: (p: PanelProps) => React.JSX.Element }>> = {
  PENDING_TECH_REVIEW: { permission: 'tender.tech_review', stage: 'Stage 2 · Tech', title: 'Can we bid for this?', notifies: 'Sales and Admin', Panel: TechReview },
  ON_HOLD: { permission: 'tender.tech_review', stage: 'Stage 2 · Tech', title: 'On hold: decide on this bid', notifies: 'Sales and Admin', Panel: TechReview },
  BID_PREPARATION: { permission: 'tender.bid_prep', stage: 'Stage 3 · Sales', title: 'Bid preparation', notifies: 'Pre-bid attendees and Admin', Panel: BidPrep },
  QUOTATION: { permission: 'tender.quote', stage: 'Stage 4 · Sales', title: 'Quotation', notifies: 'Tech and Admin', Panel: Quotation },
  COSTING: { permission: 'tender.costing', stage: 'Stage 5 · Tech', title: 'BOM and cost price', notifies: 'Sales (with margin) and Admin', Panel: Costing },
  TEAM_ASSIGNMENT: { permission: 'tender.team', stage: 'Stage 6 · Tech', title: 'Project team', notifies: 'The project manager, team and Admin', Panel: Team },
  RESULT_AWAITED: { permission: 'tender.result', stage: 'Stage 7 · Sales', title: 'Result', notifies: 'Admin, Sales and the project team', Panel: Result },
  WON: { permission: 'tender.order', stage: 'Stage 8 · Sales', title: 'Order received', notifies: 'Admin, the project manager and team', Panel: Order },
};

export function StagePanel({ tender, onDone }: PanelProps) {
  const { can } = useAuth();
  const cfg = PANELS[tender.status];
  if (!cfg) return null;
  if (!can(cfg.permission)) {
    return (
      <div className="alert alert-info mb-0" role="status">
        Waiting on <b>{cfg.stage}</b>: {cfg.title.toLowerCase()}. You’ll see it here when it’s done.
      </div>
    );
  }
  return (
    <div className="card">
      <div className="card-status-start bg-primary" />
      <div className="card-header">
        <div>
          <div className="text-uppercase text-secondary small fw-bold">{cfg.stage} · your action</div>
          <h3 className="card-title fs-3 mt-1">{cfg.title}</h3>
        </div>
        <div className="card-actions text-secondary small">On save, notifies: {cfg.notifies}</div>
      </div>
      <cfg.Panel tender={tender} onDone={onDone} />
    </div>
  );
}

// ── shared helpers ──

function useEmployees() {
  const [list, setList] = useState<Employee[]>([]);
  useEffect(() => {
    api<Employee[]>('/employees').then((l) => setList(l.filter((e) => e.isActive !== false))).catch(() => {});
  }, []);
  return list;
}

function useSubmit(tender: Tender, onDone: () => void) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(path: string, body: unknown) {
    setBusy(true);
    setError('');
    try {
      await api(`/tenders/${tender.id}/${path}`, { body });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { submit, error, busy };
}

const iso = (v: string) => (v ? new Date(v).toISOString() : undefined);

function Footer(props: { error: string; busy: boolean; disabled?: boolean; label: string; onClick: () => void }) {
  return (
    <div className="card-footer">
      {props.error && <div className="alert alert-danger" role="alert">Error: {props.error}</div>}
      <div className="d-flex">
        <button type="button" className="btn btn-primary ms-auto" disabled={props.busy || props.disabled} onClick={props.onClick}>
          {props.busy ? <span className="spinner-border spinner-border-sm me-2" /> : <IconCheck size={18} className="me-2" />}
          {props.label}
        </button>
      </div>
    </div>
  );
}

/** Tabler button group acting as radio buttons. */
function Choice<T extends string>(props: { name: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="btn-group w-100" role="group" aria-label={props.name}>
      {props.options.map((o) => (
        <Fragment key={o.value}>
          <input
            type="radio"
            className="btn-check"
            name={props.name}
            id={`${props.name}-${o.value}`}
            checked={props.value === o.value}
            onChange={() => props.onChange(o.value)}
          />
          <label className="btn btn-outline-primary" htmlFor={`${props.name}-${o.value}`}>{o.label}</label>
        </Fragment>
      ))}
    </div>
  );
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; hint?: string }) {
  const id = props.label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return (
    <div>
      <label className={`form-label ${props.required ? 'required' : ''}`} htmlFor={id}>{props.label}</label>
      <input id={id} className="form-control" type={props.type ?? 'text'} value={props.value} onChange={(e) => props.onChange(e.target.value)} />
      {props.hint && <small className="form-hint">{props.hint}</small>}
    </div>
  );
}

/** Tabler selectgroup pills for picking several employees. */
function PeoplePicker(props: { label: string; options: Employee[]; value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (id: string) =>
    props.onChange(props.value.includes(id) ? props.value.filter((x) => x !== id) : [...props.value, id]);
  return (
    <div>
      <div className="form-label">{props.label}</div>
      <div className="form-selectgroup form-selectgroup-pills">
        {props.options.map((e) => (
          <label key={e.id} className="form-selectgroup-item">
            <input type="checkbox" className="form-selectgroup-input" checked={props.value.includes(e.id)} onChange={() => toggle(e.id)} />
            <span className="form-selectgroup-label">{e.name} <span className="text-secondary">· {e.role.name}</span></span>
          </label>
        ))}
        {props.options.length === 0 && <span className="text-secondary">No employees found</span>}
      </div>
    </div>
  );
}

// ── Stage 2 · Tech: Yes / No / On hold ──

function TechReview({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [decision, setDecision] = useState<'YES' | 'NO' | 'ON_HOLD'>('YES');
  const [reason, setReason] = useState('');
  const [reviewOn, setReviewOn] = useState('');
  const spec = tender.documents.find((d) => d.type === 'TECH_SPEC');
  const next = {
    YES: 'Moves to bid preparation (Sales).',
    NO: 'The tender moves to Not bidding and stops.',
    ON_HOLD: 'The tender is parked until the review date; you get a reminder that day.',
  }[decision];

  return (
    <>
      <div className="card-body">
        <div className="row g-3">
          <div className="col-md-5">
            <div className="datagrid">
              <div className="datagrid-item"><div className="datagrid-title">Tech specification</div><div className="datagrid-content">{spec?.fileName ?? '—'}</div></div>
              <div className="datagrid-item"><div className="datagrid-title">Quantity</div><div className="datagrid-content">{tender.quantity ?? '—'}</div></div>
              <div className="datagrid-item"><div className="datagrid-title">Item category</div><div className="datagrid-content">{tender.itemCategory ?? '—'}</div></div>
            </div>
          </div>
          <div className="col-md-7">
            <div className="form-label">Decision</div>
            <Choice name="decision" value={decision} onChange={setDecision}
              options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }, { value: 'ON_HOLD', label: 'On hold' }]} />
            <div className="form-hint mt-2">{next}</div>
            {decision !== 'YES' && (
              <div className="mt-3">
                <label className="form-label required" htmlFor="reason">Reason</label>
                <textarea id="reason" className="form-control" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
            )}
            {decision === 'ON_HOLD' && (
              <div className="mt-3">
                <Field label="Review on" type="date" value={reviewOn} onChange={setReviewOn} hint="Leave empty for 3 days from today." />
              </div>
            )}
          </div>
        </div>
      </div>
      <Footer error={error} busy={busy} disabled={decision !== 'YES' && !reason} label="Submit decision"
        onClick={() => submit('tech-decision', { decision, reason: reason || undefined, reviewOn: iso(reviewOn) })} />
    </>
  );
}

// ── Stage 3 · Sales: 2IC, CO, pre-bid ──

function BidPrep({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const employees = useEmployees();
  const [f, setF] = useState({ secondInChargeName: '', secondInChargePhone: '', coName: '', coPhone: '' });
  const [attending, setAttending] = useState<'YES' | 'NO' | null>(null);
  const [skipReason, setSkipReason] = useState('');
  const [attendeeIds, setAttendeeIds] = useState<string[]>([]);

  return (
    <>
      <div className="card-body">
        <div className="row g-3">
          <div className="col-md-6 col-lg-3"><Field label="2IC name" required value={f.secondInChargeName} onChange={(v) => setF({ ...f, secondInChargeName: v })} /></div>
          <div className="col-md-6 col-lg-3"><Field label="2IC phone" required type="tel" value={f.secondInChargePhone} onChange={(v) => setF({ ...f, secondInChargePhone: v })} /></div>
          <div className="col-md-6 col-lg-3"><Field label="CO name" required value={f.coName} onChange={(v) => setF({ ...f, coName: v })} /></div>
          <div className="col-md-6 col-lg-3"><Field label="CO phone" required type="tel" value={f.coPhone} onChange={(v) => setF({ ...f, coPhone: v })} /></div>
          <div className="col-md-4">
            <div className="form-label required">Attending the pre-bid meeting?</div>
            <Choice name="prebid" value={attending} onChange={setAttending} options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }]} />
          </div>
          <div className="col-md-8">
            {attending === 'YES' && <PeoplePicker label="Who will attend" options={employees} value={attendeeIds} onChange={setAttendeeIds} />}
            {attending === 'NO' && <Field label="Why not?" required value={skipReason} onChange={setSkipReason} />}
          </div>
        </div>
      </div>
      <Footer
        error={error}
        busy={busy}
        disabled={!attending || (attending === 'NO' && !skipReason) || (attending === 'YES' && attendeeIds.length === 0)}
        label="Save and continue to quotation"
        onClick={() =>
          submit('bid-prep', {
            ...f,
            prebidAttending: attending === 'YES',
            prebidSkipReason: attending === 'NO' ? skipReason : undefined,
            attendeeIds: attending === 'YES' ? attendeeIds : [],
          })
        }
      />
    </>
  );
}

// ── Stage 4 · Sales: quoted price + TEC ──

function Quotation({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [price, setPrice] = useState('');
  const [tec, setTec] = useState('');
  return (
    <>
      <div className="card-body">
        <div className="row g-3">
          <div className="col-md-6"><Field label="Quoted price (₹)" required type="number" value={price} onChange={setPrice} /></div>
          <div className="col-md-6"><Field label="TEC date and time" required type="datetime-local" value={tec} onChange={setTec} /></div>
        </div>
        <div className="form-hint mt-2">Tech enters the BOM and cost price next; you’ll then see the margin here.</div>
      </div>
      <Footer error={error} busy={busy} disabled={!price || !tec} label="Save and send to Tech for costing"
        onClick={() => submit('quotation', { quotedPrice: Number(price), tecDateTime: iso(tec) })} />
    </>
  );
}

// ── Stage 5 · Tech: BOM + cost price (entered, not calculated) ──

function Costing({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [items, setItems] = useState([{ description: '', make: '', quantity: '1' }]);
  const [costPrice, setCostPrice] = useState('');
  const quoted = Number(tender.quotedPrice ?? 0);
  const margin = costPrice ? quoted - Number(costPrice) : null;
  const update = (idx: number, key: string, v: string) =>
    setItems(items.map((it, i) => (i === idx ? { ...it, [key]: v } : it)));

  return (
    <>
      <div className="table-responsive">
        <table className="table card-table table-vcenter">
          <thead><tr><th>Item</th><th>Make</th><th style={{ width: 140 }}>Qty</th><th className="w-1" /></tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td><input className="form-control" aria-label={`Item ${i + 1}`} value={it.description} onChange={(e) => update(i, 'description', e.target.value)} /></td>
                <td><input className="form-control" aria-label={`Make ${i + 1}`} value={it.make} onChange={(e) => update(i, 'make', e.target.value)} /></td>
                <td><input className="form-control" aria-label={`Quantity ${i + 1}`} type="number" min={1} value={it.quantity} onChange={(e) => update(i, 'quantity', e.target.value)} /></td>
                <td>
                  <button type="button" className="btn btn-ghost-secondary btn-icon" aria-label={`Remove line ${i + 1}`}
                    disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                    <IconTrash size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-body">
        <button type="button" className="btn btn-outline-secondary mb-3" onClick={() => setItems([...items, { description: '', make: '', quantity: '1' }])}>
          <IconPlus size={18} className="me-2" /> Add BOM line
        </button>
        <div className="row g-3 align-items-end">
          <div className="col-md-4"><Field label="Cost price (₹)" required type="number" value={costPrice} onChange={setCostPrice} hint="Entered by Tech." /></div>
          <div className="col-md-8">
            <div className="datagrid">
              <div className="datagrid-item"><div className="datagrid-title">Quoted price (Sales)</div><div className="datagrid-content">{inr(quoted)}</div></div>
              <div className="datagrid-item">
                <div className="datagrid-title">Margin Sales will see</div>
                <div className={`datagrid-content fw-bold ${margin != null && margin < 0 ? 'text-crimson' : ''}`}>
                  {margin == null ? '—' : `${inr(margin)}${quoted ? ` (${((margin / quoted) * 100).toFixed(1)}%)` : ''}${margin < 0 ? ', below cost' : ''}`}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <Footer
        error={error}
        busy={busy}
        disabled={!costPrice || items.some((i) => !i.description)}
        label="Save BOM and cost price"
        onClick={() =>
          submit('costing', {
            items: items.map((i) => ({ description: i.description, make: i.make || undefined, quantity: Number(i.quantity) })),
            costPrice: Number(costPrice),
          })
        }
      />
    </>
  );
}

// ── Stage 6 · Tech: project manager + team ──

function Team({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const employees = useEmployees();
  const [pm, setPm] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  return (
    <>
      <div className="card-body">
        <div className="row g-3">
          <div className="col-md-4">
            <label className="form-label required" htmlFor="pm">Project manager</label>
            <select id="pm" className="form-select" value={pm} onChange={(e) => setPm(e.target.value)}>
              <option value="">Select…</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.role.name})</option>)}
            </select>
          </div>
          <div className="col-md-8">
            <PeoplePicker label="Team members" options={employees.filter((e) => e.id !== pm)} value={members} onChange={setMembers} />
          </div>
        </div>
      </div>
      <Footer error={error} busy={busy} disabled={!pm} label="Save team"
        onClick={() => submit('team', { projectManagerId: pm, memberIds: members })} />
    </>
  );
}

// ── Stage 7 · Sales: competitors, L1/L2/L3 ──

function Result({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [qualified, setQualified] = useState<'YES' | 'NO' | null>(null);
  const [reason, setReason] = useState('');
  const [bidders, setBidders] = useState([
    { bidderName: 'Inside FPV', isOurCompany: true, finalPrice: tender.quotedPrice ?? '' },
    { bidderName: '', isOurCompany: false, finalPrice: '' },
  ]);
  const update = (idx: number, key: string, v: string) =>
    setBidders(bidders.map((b, i) => (i === idx ? { ...b, [key]: v } : b)));

  // live ranking preview (the server does the real ranking)
  const priced = bidders.map((b, i) => ({ i, p: Number(b.finalPrice) })).filter((x) => x.p > 0).sort((a, b) => a.p - b.p);
  const rank: Record<number, number> = {};
  priced.forEach((x, idx) => (rank[x.i] = idx > 0 && x.p === priced[idx - 1]!.p ? rank[priced[idx - 1]!.i]! : idx + 1));
  const ourRank = rank[bidders.findIndex((b) => b.isOurCompany)];
  const outcome = qualified === 'NO' ? 'Disqualified' : qualified === 'YES' && priced.length ? (ourRank === 1 ? 'Won' : 'Lost') : null;

  return (
    <>
      <div className="card-body">
        <div className="row g-3">
          <div className="col-md-4">
            <div className="form-label required">Did we qualify?</div>
            <Choice name="qualified" value={qualified} onChange={setQualified} options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }]} />
          </div>
          {qualified === 'NO' && <div className="col-md-8"><Field label="Why not?" required value={reason} onChange={setReason} /></div>}
        </div>
      </div>
      <div className="table-responsive">
        <table className="table card-table table-vcenter">
          <thead><tr><th className="w-1">Rank</th><th>Bidder</th><th style={{ width: 240 }}>Final price (₹)</th><th className="w-1" /></tr></thead>
          <tbody>
            {bidders.map((b, i) => (
              <tr key={i}>
                <td className="fw-bold">{rank[i] ? `L${rank[i]}` : '—'}</td>
                <td>
                  <input className="form-control" aria-label={`Bidder ${i + 1}`} placeholder="Competitor name" value={b.bidderName}
                    readOnly={b.isOurCompany} onChange={(e) => update(i, 'bidderName', e.target.value)} />
                </td>
                <td><input className="form-control" aria-label={`Final price ${i + 1}`} type="number" value={b.finalPrice} onChange={(e) => update(i, 'finalPrice', e.target.value)} /></td>
                <td>
                  {!b.isOurCompany && (
                    <button type="button" className="btn btn-ghost-secondary btn-icon" aria-label={`Remove bidder ${i + 1}`}
                      onClick={() => setBidders(bidders.filter((_, j) => j !== i))}>
                      <IconTrash size={18} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-body">
        <button type="button" className="btn btn-outline-secondary" onClick={() => setBidders([...bidders, { bidderName: '', isOurCompany: false, finalPrice: '' }])}>
          <IconPlus size={18} className="me-2" /> Add competitor
        </button>
        {outcome && (
          <div className={`alert mt-3 mb-0 ${outcome === 'Won' ? 'alert-success' : 'alert-secondary'}`} role="status">
            <b>Outcome: {outcome}.</b> L1 (lowest price) is Inside FPV → Won; anyone else at L1 → Lost.
          </div>
        )}
      </div>
      <Footer
        error={error}
        busy={busy}
        disabled={!qualified || (qualified === 'NO' && !reason)}
        label="Save result"
        onClick={() =>
          submit('result', {
            qualified: qualified === 'YES',
            disqualifyReason: qualified === 'NO' ? reason : undefined,
            bidders: bidders
              .filter((b) => b.bidderName)
              .map((b) => ({ bidderName: b.bidderName, isOurCompany: b.isOurCompany, finalPrice: b.finalPrice ? Number(b.finalPrice) : undefined })),
          })
        }
      />
    </>
  );
}

// ── Stage 8 · Sales: order + delivery date ──

function Order({ tender, onDone }: PanelProps) {
  const [file, setFile] = useState<File | null>(null);
  const [orderNo, setOrderNo] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [months, setMonths] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const preview = orderDate && Number(months) > 0
    ? addMonths(new Date(orderDate), Number(months)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

  async function save() {
    if (!file) return;
    setBusy(true);
    setError('');
    const fd = new FormData();
    fd.append('orderDocument', file);
    fd.append('orderNo', orderNo);
    fd.append('orderDate', new Date(orderDate).toISOString());
    fd.append('durationMonths', months);
    try {
      await api(`/tenders/${tender.id}/order`, { body: fd });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card-body">
        <div className="row g-3">
          <div className="col-12">
            <label className="form-label required" htmlFor="orderDoc">Formal order document (PDF)</label>
            <input id="orderDoc" type="file" accept="application/pdf" className="form-control" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="col-md-4"><Field label="Order no" value={orderNo} onChange={setOrderNo} /></div>
          <div className="col-md-4"><Field label="Order date" required type="date" value={orderDate} onChange={setOrderDate} /></div>
          <div className="col-md-4"><Field label="Duration (months)" required type="number" value={months} onChange={setMonths} /></div>
          <div className="col-12">
            <div className="card card-sm bg-primary-lt border-0">
              <div className="card-body">
                <div className="text-secondary small fw-bold text-uppercase">Delivery date (order date + duration)</div>
                <div className="h2 mb-0 mt-1">{preview}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <Footer error={error} busy={busy} disabled={!file || !orderDate || !months} label="Save order" onClick={save} />
    </>
  );
}

// Same rule as the backend: clamp to month end (31 Jan + 1 month = 28 Feb)
function addMonths(date: Date, months: number) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d;
}
