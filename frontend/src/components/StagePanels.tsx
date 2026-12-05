'use client';

import { IconCheck, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { DocList, DocUploader } from './Documents';
import { PeoplePicker } from './PeoplePicker';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, inr, type Employee, type Tender, type TenderStatus } from '@/lib/types';

type PanelProps = { tender: Tender; onDone: () => void };

/** Which panel appears at each status, and the permission needed to see it. */
const PANELS: Partial<Record<TenderStatus, { permission: string; step: number; team: string; title: string; Panel: (p: PanelProps) => React.JSX.Element }>> = {
  PENDING_TECH_REVIEW: { permission: 'tech_review.edit', step: 2, team: 'Tech', title: 'Technical Feasibility Review', Panel: TechReview },
  ON_HOLD: { permission: 'tech_review.edit', step: 2, team: 'Tech', title: 'Technical Feasibility Review (On Hold)', Panel: TechReview },
  BID_PREPARATION: { permission: 'bid_prep.edit', step: 3, team: 'Sales', title: 'Bid Participation Details', Panel: BidPrep },
  QUOTATION: { permission: 'quotation.edit', step: 4, team: 'Sales', title: 'Quotation and TEC Schedule', Panel: Quotation },
  COSTING: { permission: 'costing.edit', step: 5, team: 'Tech', title: 'Cost Price and Bill of Materials', Panel: Costing },
  TEAM_ASSIGNMENT: { permission: 'team.edit', step: 6, team: 'Tech', title: 'Project Team and TEC Nomination', Panel: Team },
  TEC: { permission: 'tec.edit', step: 7, team: 'Sales', title: 'Technical Evaluation Committee (TEC)', Panel: Tec },
  RESULT_AWAITED: { permission: 'final_prices.edit', step: 8, team: 'Sales', title: 'Final Prices and Ranking', Panel: Result },
  WON: { permission: 'orders.edit', step: 9, team: 'Sales', title: 'Purchase Order Details', Panel: Order },
};

export function StagePanel({ tender, onDone }: PanelProps) {
  const { can } = useAuth();
  const cfg = PANELS[tender.status];
  if (!cfg) return null;
  if (!can(cfg.permission)) {
    return (
      <div className="alert info" role="status">
        <b>Pending with {cfg.team}:</b> {cfg.title} (step {cfg.step} of 9).
      </div>
    );
  }
  return (
    <div className="card action">
      <div className="eyebrow">Step {cfg.step} of 9 · Action required</div>
      <h2 style={{ marginTop: 4 }}>{cfg.title}</h2>
      <cfg.Panel tender={tender} onDone={onDone} />
    </div>
  );
}

/** Only people with this role, e.g. Tech staff for the Tech TEC attendees (Admin isn't listed). */
const ofRole = (list: Employee[], role: string) => list.filter((e) => e.role.name === role);
const TECH_EMPTY = 'No Tech employees yet. Add them on the Users page with the Tech role.';

/** True if this status has an action form (otherwise the tender is finished or closed at that step). */
export const hasActionPanel = (status: TenderStatus) => !!PANELS[status];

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
      onDone(); // reload anyway: if the step did go through, the page moves on to the next stage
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

// ── Stage 2 · Tech: Yes / No / On hold ──

function TechReview({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [decision, setDecision] = useState<'YES' | 'NO' | 'ON_HOLD'>('YES');
  const [reason, setReason] = useState('');
  const [reviewOn, setReviewOn] = useState('');
  const spec = tender.documents.find((d) => d.type === 'TECH_SPEC');
  const next = {
    YES: 'Moves to bid participation (Sales).',
    NO: 'The tender moves to Not bidding and stops.',
    ON_HOLD: 'The tender is parked until the review date; you get a reminder that day.',
  }[decision];

  return (
    <>
      <dl className="facts" style={{ marginBottom: 12 }}>
        <div><dt>Item category</dt><dd>{tender.itemCategory ?? '—'}</dd></div>
        <div><dt>Quantity</dt><dd>{tender.quantity ?? '—'}</dd></div>
      </dl>
      <div style={{ marginBottom: 18 }}>
        <DocList tender={tender} docs={spec ? [spec] : []} empty="No tech specification uploaded" />
      </div>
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
  const [otherAttendees, setOtherAttendees] = useState<string[]>([]);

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
        {attending === 'YES' && (
          <PeoplePicker label="Who will attend" required options={ofRole(employees, 'Sales')} value={attendeeIds} onChange={setAttendeeIds}
            allowOthers others={otherAttendees} onOthersChange={setOtherAttendees}
            placeholder="Type a name and press Enter, or pick from Sales"
            emptyText="Type a name and press Enter" />
        )}
        {attending === 'NO' && <Field label="Why not?" required full value={skipReason} onChange={setSkipReason} />}
      </div>

      <h3 style={{ fontSize: 14.5, margin: '24px 0 10px', paddingTop: 18, borderTop: '1px solid var(--line)' }}>
        Bid documents <span style={{ color: 'var(--muted)', fontWeight: 400 }}>· upload as many as needed; you can add more until the final prices</span>
      </h3>
      <DocList tender={tender} docs={tender.documents.filter((d) => d.type === 'BID_SUBMISSION')} canRemove onChanged={onDone}
        empty="No bid documents uploaded yet" />
      <div style={{ marginTop: 12 }}><DocUploader tender={tender} type="BID_SUBMISSION" onDone={onDone} /></div>

      <Footer
        error={error}
        busy={busy}
        disabled={!attending || (attending === 'NO' && !skipReason) || (attending === 'YES' && attendeeIds.length + otherAttendees.length === 0)}
        label="Save and continue to quotation"
        onClick={() =>
          submit('bid-prep', {
            ...f,
            prebidAttending: attending === 'YES',
            prebidSkipReason: attending === 'NO' ? skipReason : undefined,
            attendeeIds: attending === 'YES' ? attendeeIds : [],
            otherAttendees: attending === 'YES' ? otherAttendees : [],
          })
        }
      />
    </>
  );
}

// ── Stage 4 · Sales: quoted price + TEC date/time and venue ──

function Quotation({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const [price, setPrice] = useState('');
  const [tec, setTec] = useState('');
  const [venue, setVenue] = useState('');
  return (
    <>
      <div className="form">
        <Field label="Quoted price (₹)" required type="number" value={price} onChange={setPrice} />
        <Field label="TEC date and time" required type="datetime-local" value={tec} onChange={setTec} />
        <Field label="TEC venue" required full value={venue} onChange={setVenue} hint="Where the technical evaluation will happen." />
        <div className="field full"><span className="hint">Tech enters the BOM and cost price next; you’ll then see the margin.</span></div>
      </div>
      <Footer error={error} busy={busy} disabled={!price || !tec || !venue.trim()} label="Save and send to Tech for cost price"
        onClick={() => submit('quotation', { quotedPrice: Number(price), tecDateTime: iso(tec), tecVenue: venue.trim() })} />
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
          <thead><tr><th>Item description</th><th>Manufacturer / Brand <span style={{ fontWeight: 400, color: 'var(--muted)' }}>(optional)</span></th><th style={{ width: 130 }}>Quantity</th><th style={{ width: 56 }} /></tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td><input className="cin" aria-label={`Item description ${i + 1}`} placeholder="e.g. Brushless motor 2207" value={it.description} onChange={(e) => update(i, 'description', e.target.value)} /></td>
                <td><input className="cin" aria-label={`Manufacturer or brand ${i + 1}`} placeholder="e.g. T-Motor" value={it.make} onChange={(e) => update(i, 'make', e.target.value)} /></td>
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

// ── Stage 6 · Tech: project manager + team + which Tech employees go to the TEC ──

function Team({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  const employees = useEmployees();
  const tech = ofRole(employees, 'Tech');
  const [pm, setPm] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [otherMembers, setOtherMembers] = useState<string[]>([]);
  const [tecIds, setTecIds] = useState<string[]>([]);
  const [otherTec, setOtherTec] = useState<string[]>([]);
  // The TEC group is often the same people as the team: copy them in one click
  const copyTeam = () => {
    setTecIds([...new Set([...(pm ? [pm] : []), ...members])]);
    setOtherTec(otherMembers);
  };
  return (
    <>
      <div className="form">
        <div className="field">
          <label className="req" htmlFor="pm">Project manager</label>
          <select id="pm" value={pm} onChange={(e) => setPm(e.target.value)}>
            <option value="">Select…</option>
            {tech.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <span className="hint">Leads the project if the order is won.</span>
        </div>
        <TecInfo tender={tender} />
        <PeoplePicker label="Project team" options={tech.filter((e) => e.id !== pm)} value={members} onChange={setMembers}
          allowOthers others={otherMembers} onOthersChange={setOtherMembers}
          placeholder="Type a name and press Enter, or pick from Tech" emptyText="Type a name and press Enter"
          hint="People who will work on the project if the order is won." />
        <PeoplePicker label="TEC attendees from Tech" required options={tech} value={tecIds} onChange={setTecIds}
          allowOthers others={otherTec} onOthersChange={setOtherTec}
          placeholder="Type a name and press Enter, or pick from Tech" emptyText="Type a name and press Enter"
          hint={
            <>
              People who will go to the TEC on {fmtDateTime(tender.tecDateTime)} for the presentation or demonstration.{' '}
              {(pm || members.length > 0 || otherMembers.length > 0) && (
                <button type="button" className="btn ghost sm" style={{ marginLeft: 4 }} onClick={copyTeam}>
                  Same as the project team
                </button>
              )}
            </>
          } />
      </div>
      <Footer error={error} busy={busy} disabled={!pm || tecIds.length + otherTec.length === 0} label="Save team and TEC attendees"
        onClick={() => submit('team', {
          projectManagerId: pm, memberIds: members, otherMembers, tecAttendeeIds: tecIds, otherTecAttendees: otherTec,
        })} />
    </>
  );
}

/** TEC date/venue as set by Sales, shown wherever someone picks attendees. */
function TecInfo({ tender }: { tender: Tender }) {
  return (
    <dl className="facts" style={{ alignSelf: 'end' }}>
      <div><dt>TEC date and time</dt><dd>{fmtDateTime(tender.tecDateTime)}</dd></div>
      <div><dt>TEC venue</dt><dd>{tender.tecVenue ?? '—'}</dd></div>
    </dl>
  );
}

// ── Stage 7 · Sales: Sales TEC attendees, then the TEC result ──

function Tec({ tender, onDone }: PanelProps) {
  const employees = useEmployees();
  const techGoing = tender.tecAttendees.filter((a) => a.side === 'TECH');
  const salesSaved = tender.tecAttendees.filter((a) => a.side === 'SALES');

  // 7a: Sales attendees (can be saved more than once)
  const att = useSubmit(tender, onDone);
  const [salesIds, setSalesIds] = useState<string[]>(salesSaved.map((a) => a.user.id));

  // 7b: TEC result
  const res = useSubmit(tender, onDone);
  const [weQualified, setWeQualified] = useState<'YES' | 'NO' | null>(null);
  const [reason, setReason] = useState('');
  const [competitors, setCompetitors] = useState([{ bidderName: '', qualified: true }]);
  const updateC = (idx: number, patch: Partial<{ bidderName: string; qualified: boolean }>) =>
    setCompetitors(competitors.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  const named = competitors.filter((c) => c.bidderName.trim());

  return (
    <>
      <dl className="facts" style={{ marginBottom: 18 }}>
        <div><dt>TEC date and time</dt><dd>{fmtDateTime(tender.tecDateTime)}</dd></div>
        <div><dt>TEC venue</dt><dd>{tender.tecVenue ?? '—'}</dd></div>
        <div><dt>Going from Tech</dt><dd>{[...techGoing.map((a) => a.user.name), ...(tender.tecOtherTech ?? [])].join(', ') || '—'}</dd></div>
        <div><dt>Going from Sales</dt><dd>{salesSaved.map((a) => a.user.name).join(', ') || 'Not chosen yet'}</dd></div>
      </dl>

      <h3 style={{ fontSize: 14.5, margin: '4px 0 10px' }}>1. Who from Sales goes</h3>
      <div className="form">
        <PeoplePicker label="Sales attendees" required options={ofRole(employees, 'Sales')} value={salesIds} onChange={setSalesIds}
          emptyText="No Sales employees yet. Add them on the Users page with the Sales role." />
      </div>
      {att.error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>Error: {att.error}</div>}
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" className="btn" disabled={att.busy || salesIds.length === 0}
          onClick={() => att.submit('tec-attendees', { salesAttendeeIds: salesIds })}>
          {att.busy ? <span className="spin" /> : <IconCheck className="i" stroke={2} />} {salesSaved.length ? 'Update Sales attendees' : 'Save Sales attendees'}
        </button>
        <span className="hint">Attendees are notified with the date and venue, and reminded the day before.</span>
      </div>

      <h3 style={{ fontSize: 14.5, margin: '26px 0 10px', paddingTop: 18, borderTop: '1px solid var(--line)' }}>TEC documents <span style={{ color: 'var(--muted)', fontWeight: 400 }}>· optional: minutes, letters, competitor sheets</span></h3>
      <DocList tender={tender} docs={tender.documents.filter((d) => d.type === 'TEC_DOCUMENT')} canRemove onChanged={onDone} empty="No TEC documents yet" />
      <div style={{ marginTop: 12 }}><DocUploader tender={tender} type="TEC_DOCUMENT" onDone={onDone} /></div>

      <h3 style={{ fontSize: 14.5, margin: '26px 0 10px', paddingTop: 18, borderTop: '1px solid var(--line)' }}>2. TEC result (after the evaluation)</h3>
      <div className="form" style={{ marginBottom: 14 }}>
        <Choice label="Did Inside FPV qualify?" value={weQualified} onChange={setWeQualified} options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }]} />
        {weQualified === 'NO' && <Field label="Why not?" required value={reason} onChange={setReason} />}
      </div>
      <div className="field"><label>Competitors at the TEC</label></div>
      <div className="tw" style={{ margin: '8px -20px 14px' }}>
        <table>
          <thead><tr><th>Competitor</th><th style={{ width: 260 }}>Qualified?</th><th style={{ width: 56 }} /></tr></thead>
          <tbody>
            {competitors.map((c, i) => (
              <tr key={i}>
                <td><input className="cin" aria-label={`Competitor ${i + 1}`} placeholder="Competitor name" value={c.bidderName} onChange={(e) => updateC(i, { bidderName: e.target.value })} /></td>
                <td>
                  <div className="chips" role="group" aria-label={`Did competitor ${i + 1} qualify?`}>
                    <button type="button" className="chip" aria-pressed={c.qualified} onClick={() => updateC(i, { qualified: true })}>Qualified</button>
                    <button type="button" className="chip" aria-pressed={!c.qualified} onClick={() => updateC(i, { qualified: false })}>Not qualified</button>
                  </div>
                </td>
                <td>
                  <button type="button" className="btn ghost sm" aria-label={`Remove competitor ${i + 1}`} disabled={competitors.length === 1}
                    onClick={() => setCompetitors(competitors.filter((_, j) => j !== i))}>
                    <IconTrash className="i" stroke={1.8} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => setCompetitors([...competitors, { bidderName: '', qualified: true }])}>
        <IconPlus className="i" stroke={2} /> Add competitor
      </button>
      {weQualified && (
        <div className={`alert ${weQualified === 'YES' ? 'good' : 'warn'}`} role="status" style={{ marginTop: 14 }}>
          {weQualified === 'YES'
            ? `We qualified. ${named.filter((c) => c.qualified).length} of ${named.length} competitors qualified. Next: final prices.`
            : 'We did not qualify. The tender will end as Disqualified at TEC.'}
        </div>
      )}
      <Footer
        error={res.error}
        busy={res.busy}
        disabled={!weQualified || (weQualified === 'NO' && !reason) || salesSaved.length === 0}
        label="Save TEC result"
        onClick={() =>
          res.submit('tec-result', {
            weQualified: weQualified === 'YES',
            disqualifyReason: weQualified === 'NO' ? reason : undefined,
            competitors: named.map((c) => ({ bidderName: c.bidderName.trim(), qualified: c.qualified })),
          })
        }
      />
      {salesSaved.length === 0 && <div className="hint" style={{ textAlign: 'right', marginTop: 6 }}>Save the Sales attendees first.</div>}
    </>
  );
}

// ── Stage 8 · Sales: final price for every competitor → L1/L2/L3 ──

function Result({ tender, onDone }: PanelProps) {
  const { submit, error, busy } = useSubmit(tender, onDone);
  // start from the TEC list (us + every competitor present), Sales can add more
  const fromTec = tender.bidResults.length
    ? tender.bidResults.map((b) => ({ bidderName: b.bidderName, isOurCompany: b.isOurCompany, qualified: b.qualified, fromTec: true,
        finalPrice: b.finalPrice ?? (b.isOurCompany ? tender.quotedPrice ?? '' : '') }))
    : [{ bidderName: 'Inside FPV', isOurCompany: true, qualified: true, fromTec: true, finalPrice: tender.quotedPrice ?? '' }];
  const [bidders, setBidders] = useState(fromTec);
  const update = (idx: number, key: string, v: string) =>
    setBidders(bidders.map((b, i) => (i === idx ? { ...b, [key]: v } : b)));

  // live ranking preview (the server does the real ranking)
  const priced = bidders.map((b, i) => ({ i, p: Number(b.finalPrice) })).filter((x) => x.p > 0).sort((a, b) => a.p - b.p);
  const rank: Record<number, number> = {};
  priced.forEach((x, idx) => (rank[x.i] = idx > 0 && x.p === priced[idx - 1]!.p ? rank[priced[idx - 1]!.i]! : idx + 1));
  const ourRank = rank[bidders.findIndex((b) => b.isOurCompany)];
  const outcome = priced.length ? (ourRank === 1 ? 'Won' : 'Lost') : null;

  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>Enter the final price for every competitor. The lowest price is L1.</p>
      <div className="tw" style={{ margin: '0 -20px 14px' }}>
        <table>
          <thead><tr><th style={{ width: 70 }}>Rank</th><th>Bidder</th><th>At TEC</th><th style={{ width: 220 }}>Final price (₹)</th><th style={{ width: 56 }} /></tr></thead>
          <tbody>
            {bidders.map((b, i) => (
              <tr key={i}>
                <td className="t">{rank[i] ? `L${rank[i]}` : '—'}</td>
                <td>
                  <input className="cin" aria-label={`Bidder ${i + 1}`} placeholder="Competitor name" value={b.bidderName}
                    readOnly={b.fromTec} onChange={(e) => update(i, 'bidderName', e.target.value)} />
                </td>
                <td>
                  {b.fromTec
                    ? <span className={`pill ${b.qualified ? 'p-good' : 'p-mute'}`}>{b.qualified ? 'Qualified' : 'Not qualified'}</span>
                    : <span className="hint">Added now</span>}
                </td>
                <td><input className="cin" aria-label={`Final price ${i + 1}`} type="number" value={b.finalPrice} onChange={(e) => update(i, 'finalPrice', e.target.value)} /></td>
                <td>
                  {!b.isOurCompany && !b.fromTec && (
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
      <button type="button" className="btn" onClick={() => setBidders([...bidders, { bidderName: '', isOurCompany: false, qualified: true, fromTec: false, finalPrice: '' }])}>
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
        disabled={!bidders.find((b) => b.isOurCompany)?.finalPrice}
        label="Save final prices"
        onClick={() =>
          submit('result', {
            bidders: bidders
              .filter((b) => b.bidderName)
              .map((b) => ({ bidderName: b.bidderName, isOurCompany: b.isOurCompany, qualified: b.qualified, finalPrice: b.finalPrice ? Number(b.finalPrice) : undefined })),
          })
        }
      />
    </>
  );
}

// ── Stage 9 · Sales: order + delivery date ──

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
