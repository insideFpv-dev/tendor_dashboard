'use client';

import { IconCheck, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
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
      <div className="alert info" role="status">
        Waiting on <b>{cfg.stage}</b>: {cfg.title.toLowerCase()}. You’ll see it here when it’s done.
      </div>
    );
  }
  return (
    <div className="card action">
      <div className="eyebrow">{cfg.stage} · your action</div>
      <h2 style={{ marginTop: 4 }}>{cfg.title} <small>On save, notifies {cfg.notifies}</small></h2>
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
    <>
      {props.error && <div className="alert bad" role="alert" style={{ marginTop: 16 }}>Error: {props.error}</div>}
      <div className="row end">
        <button type="button" className="btn pri" disabled={props.busy || props.disabled} onClick={props.onClick}>
          {props.busy ? <span className="spin" /> : <IconCheck className="i" stroke={2} />} {props.label}
        </button>
      </div>
    </>
  );
}

/** Harbor chips used as a single choice. */
function Choice<T extends string>(props: { label: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="field">
      <label className="req">{props.label}</label>
      <div className="chips" role="group" aria-label={props.label}>
        {props.options.map((o) => (
          <button key={o.value} type="button" className="chip" aria-pressed={props.value === o.value} onClick={() => props.onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; hint?: string; full?: boolean }) {
  const id = props.label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return (
    <div className={`field ${props.full ? 'full' : ''}`}>
      <label className={props.required ? 'req' : ''} htmlFor={id}>{props.label}</label>
      <input id={id} type={props.type ?? 'text'} value={props.value} onChange={(e) => props.onChange(e.target.value)} />
      {props.hint && <span className="hint">{props.hint}</span>}
    </div>
  );
}

/** Harbor chips used to pick several employees. */
function PeoplePicker(props: { label: string; options: Employee[]; value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (id: string) =>
    props.onChange(props.value.includes(id) ? props.value.filter((x) => x !== id) : [...props.value, id]);
  return (
    <div className="field full">
      <label>{props.label}</label>
      <div className="chips" role="group" aria-label={props.label}>
        {props.options.map((e) => (
          <button key={e.id} type="button" className="chip" aria-pressed={props.value.includes(e.id)} onClick={() => toggle(e.id)}>
            {e.name}<b>{e.role.name}</b>
          </button>
        ))}
        {props.options.length === 0 && <span className="hint">No employees found</span>}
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
      <dl className="facts" style={{ marginBottom: 18 }}>
        <div><dt>Tech specification</dt><dd>{spec?.fileName ?? '—'}</dd></div>
        <div><dt>Quantity</dt><dd>{tender.quantity ?? '—'}</dd></div>
        <div><dt>Item category</dt><dd>{tender.itemCategory ?? '—'}</dd></div>
      </dl>
      <div className="form">
        <div className="field full">
          <Choice label="Decision" value={decision} onChange={setDecision}
            options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }, { value: 'ON_HOLD', label: 'On hold' }]} />
          <span className="hint">{next}</span>
        </div>
        {decision !== 'YES' && (
          <div className="field full">
            <label className="req" htmlFor="reason">Reason</label>
            <textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        {decision === 'ON_HOLD' && (
          <Field label="Review on" type="date" value={reviewOn} onChange={setReviewOn} hint="Leave empty for 3 days from today." />
        )}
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
      <div className="form">
        <Field label="2IC name" required value={f.secondInChargeName} onChange={(v) => setF({ ...f, secondInChargeName: v })} />
        <Field label="2IC phone" required type="tel" value={f.secondInChargePhone} onChange={(v) => setF({ ...f, secondInChargePhone: v })} />
        <Field label="CO name" required value={f.coName} onChange={(v) => setF({ ...f, coName: v })} />
        <Field label="CO phone" required type="tel" value={f.coPhone} onChange={(v) => setF({ ...f, coPhone: v })} />
        <div className="field full">
          <Choice label="Attending the pre-bid meeting?" value={attending} onChange={setAttending}
            options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }]} />
        </div>
        {attending === 'YES' && <PeoplePicker label="Who will attend" options={employees} value={attendeeIds} onChange={setAttendeeIds} />}
        {attending === 'NO' && <Field label="Why not?" required full value={skipReason} onChange={setSkipReason} />}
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
      <div className="form">
        <Field label="Quoted price (₹)" required type="number" value={price} onChange={setPrice} />
        <Field label="TEC date and time" required type="datetime-local" value={tec} onChange={setTec} />
        <div className="field full"><span className="hint">Tech enters the BOM and cost price next; you’ll then see the margin.</span></div>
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
      <div className="tw" style={{ margin: '0 -20px 14px' }}>
        <table>
          <thead><tr><th>Item</th><th>Make</th><th style={{ width: 130 }}>Qty</th><th style={{ width: 56 }} /></tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td><input className="cin" aria-label={`Item ${i + 1}`} value={it.description} onChange={(e) => update(i, 'description', e.target.value)} /></td>
                <td><input className="cin" aria-label={`Make ${i + 1}`} value={it.make} onChange={(e) => update(i, 'make', e.target.value)} /></td>
                <td><input className="cin" aria-label={`Quantity ${i + 1}`} type="number" min={1} value={it.quantity} onChange={(e) => update(i, 'quantity', e.target.value)} /></td>
                <td>
                  <button type="button" className="btn ghost sm" aria-label={`Remove line ${i + 1}`} disabled={items.length === 1}
                    onClick={() => setItems(items.filter((_, j) => j !== i))}>
                    <IconTrash className="i" stroke={1.8} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => setItems([...items, { description: '', make: '', quantity: '1' }])}>
        <IconPlus className="i" stroke={2} /> Add BOM line
      </button>
      <div className="form" style={{ marginTop: 18 }}>
        <Field label="Cost price (₹)" required type="number" value={costPrice} onChange={setCostPrice} hint="Entered by Tech." />
        <dl className="facts" style={{ alignSelf: 'end' }}>
          <div><dt>Quoted price (Sales)</dt><dd>{inr(quoted)}</dd></div>
          <div>
            <dt>Margin Sales will see</dt>
            <dd className={margin != null ? (margin < 0 ? 'down' : 'up') : ''}>
              {margin == null ? '—' : `${inr(margin)}${quoted ? ` (${((margin / quoted) * 100).toFixed(1)}%)` : ''}${margin < 0 ? ', below cost' : ''}`}
            </dd>
          </div>
        </dl>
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
      <div className="form">
        <div className="field">
          <label className="req" htmlFor="pm">Project manager</label>
          <select id="pm" value={pm} onChange={(e) => setPm(e.target.value)}>
            <option value="">Select…</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.role.name})</option>)}
          </select>
        </div>
        <PeoplePicker label="Team members" options={employees.filter((e) => e.id !== pm)} value={members} onChange={setMembers} />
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
      <div className="form" style={{ marginBottom: 14 }}>
        <Choice label="Did we qualify?" value={qualified} onChange={setQualified} options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }]} />
        {qualified === 'NO' && <Field label="Why not?" required value={reason} onChange={setReason} />}
      </div>
      <div className="tw" style={{ margin: '0 -20px 14px' }}>
        <table>
          <thead><tr><th style={{ width: 70 }}>Rank</th><th>Bidder</th><th style={{ width: 220 }}>Final price (₹)</th><th style={{ width: 56 }} /></tr></thead>
          <tbody>
            {bidders.map((b, i) => (
              <tr key={i}>
                <td className="t">{rank[i] ? `L${rank[i]}` : '—'}</td>
                <td>
                  <input className="cin" aria-label={`Bidder ${i + 1}`} placeholder="Competitor name" value={b.bidderName}
                    readOnly={b.isOurCompany} onChange={(e) => update(i, 'bidderName', e.target.value)} />
                </td>
                <td><input className="cin" aria-label={`Final price ${i + 1}`} type="number" value={b.finalPrice} onChange={(e) => update(i, 'finalPrice', e.target.value)} /></td>
                <td>
                  {!b.isOurCompany && (
                    <button type="button" className="btn ghost sm" aria-label={`Remove bidder ${i + 1}`} onClick={() => setBidders(bidders.filter((_, j) => j !== i))}>
                      <IconTrash className="i" stroke={1.8} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => setBidders([...bidders, { bidderName: '', isOurCompany: false, finalPrice: '' }])}>
        <IconPlus className="i" stroke={2} /> Add competitor
      </button>
      {outcome && (
        <div className={`alert ${outcome === 'Won' ? 'good' : 'warn'}`} role="status" style={{ marginTop: 14 }}>
          <b>Outcome: {outcome}.</b> L1 (lowest price) is Inside FPV → Won; anyone else at L1 → Lost.
        </div>
      )}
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
      <div className="form">
        <div className="field full">
          <label className="req" htmlFor="orderDoc">Formal order document (PDF)</label>
          <input id="orderDoc" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <Field label="Order no" value={orderNo} onChange={setOrderNo} />
        <Field label="Order date" required type="date" value={orderDate} onChange={setOrderDate} />
        <Field label="Duration (months)" required type="number" value={months} onChange={setMonths} />
        <div className="card kpi" style={{ background: 'var(--accent-soft)', boxShadow: 'none' }}>
          <div className="l">Delivery date (order date + duration)</div>
          <div className="v">{preview}</div>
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
