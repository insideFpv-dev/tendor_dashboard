'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Employee, Tender, TenderStatus } from '@/lib/types';

type PanelProps = { tender: Tender; onDone: () => void };

/** Which panel appears at each status, and the permission needed to see it. */
const PANELS: Partial<Record<TenderStatus, { permission: string; title: string; Panel: (p: PanelProps) => React.JSX.Element }>> = {
  PENDING_TECH_REVIEW: { permission: 'tender.tech_review', title: 'Stage 2 · Tech review', Panel: TechReview },
  ON_HOLD: { permission: 'tender.tech_review', title: 'Stage 2 · Tech review (on hold)', Panel: TechReview },
  BID_PREPARATION: { permission: 'tender.bid_prep', title: 'Stage 3 · Bid preparation', Panel: BidPrep },
  QUOTATION: { permission: 'tender.quote', title: 'Stage 4 · Quotation', Panel: Quotation },
  COSTING: { permission: 'tender.costing', title: 'Stage 5 · BOM and cost price', Panel: Costing },
  TEAM_ASSIGNMENT: { permission: 'tender.team', title: 'Stage 6 · Project team', Panel: Team },
  RESULT_AWAITED: { permission: 'tender.result', title: 'Stage 7 · Result', Panel: Result },
  WON: { permission: 'tender.order', title: 'Stage 8 · Order', Panel: Order },
};

export function StagePanel({ tender, onDone }: PanelProps) {
  const { can } = useAuth();
  const cfg = PANELS[tender.status];
  if (!cfg) return null;
  if (!can(cfg.permission)) {
    return <div className="card text-gray-600">Waiting on: {cfg.title}</div>;
  }
  return (
    <div className="card border-l-8 border-l-brand">
      <h2 className="mb-4 text-xl font-bold">{cfg.title}</h2>
      <cfg.Panel tender={tender} onDone={onDone} />
    </div>
  );
}

// ── shared helpers ──

function useEmployees() {
  const [list, setList] = useState<Employee[]>([]);
  useEffect(() => {
    api<Employee[]>('/employees').then(setList).catch(() => {});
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

// ── Stage 2 · Tech: Yes / No / On hold ──

function TechReview({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [decision, setDecision] = useState<'YES' | 'NO' | 'ON_HOLD'>('YES');
  const [reason, setReason] = useState('');
  const [reviewOn, setReviewOn] = useState('');
  const spec = tender.documents.find((d) => d.type === 'TECH_SPEC');

  return (
    <div className="space-y-4">
      <p>Tech spec: <b>{spec?.fileName ?? '-'}</b> · Quantity: <b>{tender.quantity}</b> · Item category: <b>{tender.itemCategory}</b></p>
      <div className="flex gap-3">
        {(['YES', 'NO', 'ON_HOLD'] as const).map((d) => (
          <button key={d} onClick={() => setDecision(d)} className={decision === d ? 'btn' : 'btn-secondary'}>
            {{ YES: 'Yes', NO: 'No', ON_HOLD: 'On hold' }[d]}
          </button>
        ))}
      </div>
      {decision !== 'YES' && (
        <div>
          <label className="label">Reason (required)</label>
          <textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      )}
      {decision === 'ON_HOLD' && (
        <div>
          <label className="label">Review on (default: 3 days from today)</label>
          <input className="input" type="date" value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} />
        </div>
      )}
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
      <button
        className="btn"
        disabled={busy || (decision !== 'YES' && !reason)}
        onClick={() => submit('tech-decision', { decision, reason: reason || undefined, reviewOn: iso(reviewOn) })}
      >
        Submit decision
      </button>
    </div>
  );
}

// ── Stage 3 · Sales: 2IC, CO, pre-bid ──

function BidPrep({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const employees = useEmployees();
  const [f, setF] = useState({ secondInChargeName: '', secondInChargePhone: '', coName: '', coPhone: '' });
  const [attending, setAttending] = useState<boolean | null>(null);
  const [skipReason, setSkipReason] = useState('');
  const [attendeeIds, setAttendeeIds] = useState<string[]>([]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="2IC name" value={f.secondInChargeName} onChange={(v) => setF({ ...f, secondInChargeName: v })} />
        <Field label="2IC phone" value={f.secondInChargePhone} onChange={(v) => setF({ ...f, secondInChargePhone: v })} />
        <Field label="CO name" value={f.coName} onChange={(v) => setF({ ...f, coName: v })} />
        <Field label="CO phone" value={f.coPhone} onChange={(v) => setF({ ...f, coPhone: v })} />
      </div>
      <div className="flex items-center gap-3">
        <span className="label mb-0">Attending pre-bid?</span>
        <button className={attending === true ? 'btn' : 'btn-secondary'} onClick={() => setAttending(true)}>Yes</button>
        <button className={attending === false ? 'btn' : 'btn-secondary'} onClick={() => setAttending(false)}>No</button>
      </div>
      {attending === false && <Field label="Why not? (required)" value={skipReason} onChange={setSkipReason} />}
      {attending === true && (
        <MultiSelect label="Who will attend" options={employees} value={attendeeIds} onChange={setAttendeeIds} />
      )}
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
      <button
        className="btn"
        disabled={busy || attending === null}
        onClick={() =>
          submit('bid-prep', {
            ...f,
            prebidAttending: attending,
            prebidSkipReason: attending ? undefined : skipReason,
            attendeeIds: attending ? attendeeIds : [],
          })
        }
      >
        Save and continue to quotation
      </button>
    </div>
  );
}

// ── Stage 4 · Sales: quoted price + TEC ──

function Quotation({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [price, setPrice] = useState('');
  const [tec, setTec] = useState('');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Quoted price (₹)" type="number" value={price} onChange={setPrice} />
        <Field label="TEC date and time" type="datetime-local" value={tec} onChange={setTec} />
      </div>
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
      <button className="btn" disabled={busy || !price || !tec} onClick={() => submit('quotation', { quotedPrice: Number(price), tecDateTime: iso(tec) })}>
        Save and send to Tech for costing
      </button>
    </div>
  );
}

// ── Stage 5 · Tech: BOM + cost price ──

function Costing({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [items, setItems] = useState([{ description: '', make: '', quantity: '1' }]);
  const [costPrice, setCostPrice] = useState('');
  const quoted = Number(tender.quotedPrice ?? 0);
  const margin = costPrice ? quoted - Number(costPrice) : null;
  const update = (idx: number, key: string, v: string) =>
    setItems(items.map((it, i) => (i === idx ? { ...it, [key]: v } : it)));

  return (
    <div className="space-y-4">
      <table className="w-full text-left">
        <thead><tr><th>Item</th><th>Make</th><th>Qty</th></tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td><input className="input" value={it.description} onChange={(e) => update(i, 'description', e.target.value)} /></td>
              <td><input className="input" value={it.make} onChange={(e) => update(i, 'make', e.target.value)} /></td>
              <td><input className="input" type="number" value={it.quantity} onChange={(e) => update(i, 'quantity', e.target.value)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn-secondary" onClick={() => setItems([...items, { description: '', make: '', quantity: '1' }])}>+ Add line</button>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Cost price (₹), entered by Tech" type="number" value={costPrice} onChange={setCostPrice} />
        <p className="self-end text-lg">Quoted: <b>₹{quoted.toLocaleString('en-IN')}</b> · Margin: <b>{margin == null ? '-' : `₹${margin.toLocaleString('en-IN')}`}</b></p>
      </div>
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
      <button
        className="btn"
        disabled={busy || !costPrice || items.some((i) => !i.description)}
        onClick={() =>
          submit('costing', {
            items: items.map((i) => ({ description: i.description, make: i.make || undefined, quantity: Number(i.quantity) })),
            costPrice: Number(costPrice),
          })
        }
      >
        Save cost price (Sales will be notified)
      </button>
    </div>
  );
}

// ── Stage 6 · Tech: project manager + team ──

function Team({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const employees = useEmployees();
  const [pm, setPm] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  return (
    <div className="space-y-4">
      <div>
        <label className="label">Project manager</label>
        <select className="input" value={pm} onChange={(e) => setPm(e.target.value)}>
          <option value="">Select…</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.role.name})</option>)}
        </select>
      </div>
      <MultiSelect label="Team members" options={employees.filter((e) => e.id !== pm)} value={members} onChange={setMembers} />
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
      <button className="btn" disabled={busy || !pm} onClick={() => submit('team', { projectManagerId: pm, memberIds: members })}>
        Save team
      </button>
    </div>
  );
}

// ── Stage 7 · Sales: competitors, L1/L2/L3 ──

function Result({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [qualified, setQualified] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const [bidders, setBidders] = useState([
    { bidderName: 'Inside FPV', isOurCompany: true, finalPrice: tender.quotedPrice ?? '' },
    { bidderName: '', isOurCompany: false, finalPrice: '' },
  ]);
  const update = (idx: number, key: string, v: string) =>
    setBidders(bidders.map((b, i) => (i === idx ? { ...b, [key]: v } : b)));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="label mb-0">Did we qualify?</span>
        <button className={qualified === true ? 'btn' : 'btn-secondary'} onClick={() => setQualified(true)}>Yes</button>
        <button className={qualified === false ? 'btn' : 'btn-secondary'} onClick={() => setQualified(false)}>No</button>
      </div>
      {qualified === false && <Field label="Why not? (required)" value={reason} onChange={setReason} />}

      <h3 className="font-bold">Bidders and final prices</h3>
      {bidders.map((b, i) => (
        <div key={i} className="grid grid-cols-2 gap-4">
          <input className="input" placeholder="Bidder name" value={b.bidderName} disabled={b.isOurCompany} onChange={(e) => update(i, 'bidderName', e.target.value)} />
          <input className="input" type="number" placeholder="Final price (₹)" value={b.finalPrice} onChange={(e) => update(i, 'finalPrice', e.target.value)} />
        </div>
      ))}
      <button className="btn-secondary" onClick={() => setBidders([...bidders, { bidderName: '', isOurCompany: false, finalPrice: '' }])}>+ Add competitor</button>
      <p className="text-sm text-gray-600">The system ranks prices L1 (lowest), L2, L3. If L1 is Inside FPV the tender is Won, otherwise Lost.</p>
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
      <button
        className="btn"
        disabled={busy || qualified === null || (qualified === false && !reason)}
        onClick={() =>
          submit('result', {
            qualified,
            disqualifyReason: qualified ? undefined : reason,
            bidders: bidders
              .filter((b) => b.bidderName)
              .map((b) => ({ bidderName: b.bidderName, isOurCompany: b.isOurCompany, finalPrice: b.finalPrice ? Number(b.finalPrice) : undefined })),
          })
        }
      >
        Save result
      </button>
    </div>
  );
}

// ── Stage 8 · Sales: order + delivery date ──

function Order({ tender, onDone }: PanelProps) {
  const [file, setFile] = useState<File | null>(null);
  const [orderNo, setOrderNo] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [months, setMonths] = useState('');
  const [error, setError] = useState('');

  const preview = orderDate && months ? addMonths(new Date(orderDate), Number(months)).toLocaleDateString('en-IN') : '-';

  async function save() {
    if (!file) return;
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
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="label">Formal order document (PDF)</label>
        <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Order no" value={orderNo} onChange={setOrderNo} />
        <Field label="Order date" type="date" value={orderDate} onChange={setOrderDate} />
        <Field label="Duration (months)" type="number" value={months} onChange={setMonths} />
      </div>
      <p className="text-lg">Delivery date: <b>{preview}</b></p>
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
      <button className="btn" disabled={!file || !orderDate || !months} onClick={save}>Save order</button>
    </div>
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

// ── small inputs ──

function Field(props: { label: string; value: string; onChange: (v: string) => void; type?: string }) {
  return (
    <div>
      <label className="label">{props.label}</label>
      <input className="input" type={props.type ?? 'text'} value={props.value} onChange={(e) => props.onChange(e.target.value)} />
    </div>
  );
}

function MultiSelect(props: { label: string; options: Employee[]; value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (id: string) =>
    props.onChange(props.value.includes(id) ? props.value.filter((x) => x !== id) : [...props.value, id]);
  return (
    <div>
      <label className="label">{props.label}</label>
      <div className="flex flex-wrap gap-2">
        {props.options.map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => toggle(e.id)}
            className={`rounded-full border px-3 py-1 text-sm ${props.value.includes(e.id) ? 'border-brand bg-brand text-white' : 'bg-white'}`}
          >
            {e.name}
          </button>
        ))}
      </div>
    </div>
  );
}
