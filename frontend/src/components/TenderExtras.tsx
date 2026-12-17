'use client';

/**
 * The 16-step additions on the bid page (brief v2): bid items, corrigenda, buyer queries, the
 * representation against a disqualification, the reverse auction, the matching offer, and the
 * no-bid / cancel dialogs with their category and date.
 */

import { IconFileAlert, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fromIstInput, toIstInput } from '@/lib/ist';
import { amountError } from '@/lib/rules';
import { fmtDate, fmtDateTime, inr, NO_BID_CATEGORY, type Tender } from '@/lib/types';
import { DocList, DocUploader } from './Documents';
import { COMPANY_DOC_LABEL, openCompanyDoc, StatusPill, type CompanyDoc, type CompanyDocType, type DocStatus } from './CompanyDocs';
import { announceSaved, Arr, Dialog, Fact, Field, Footer, useEmployees, useLoad } from './ui';

type Props = { t: Tender; reload: () => void };

/** Runs a save, shows the toast, reloads. */
function useSave(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(fn: () => Promise<unknown>, message = 'Saved') {
    setBusy(true);
    setError('');
    try {
      await fn();
      announceSaved(message);
      reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

// ───────────── Step 1 · items ─────────────

export function ItemsCard({ t, reload }: Props) {
  const { can, user } = useAuth();
  const editable = t.state === 'OPEN' && can('bid_upload.edit') && (t.currentStep === 1 || (user?.role === 'Admin' && t.currentStep <= 3));
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState(() =>
    t.items.length ? t.items.map((i) => ({ id: i.id as string | undefined, item: i.item, unit: i.unit, qty: String(i.qty) }))
      : [{ id: undefined as string | undefined, item: t.itemCategory ?? '', unit: 'Nos', qty: t.quantity ? String(t.quantity) : '' }],
  );
  const { busy, error, run } = useSave(() => { setEditing(false); reload(); });
  const set = (i: number, k: 'item' | 'unit' | 'qty', v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const valid = rows.length > 0 && rows.every((r) => r.item.trim() && Number(r.qty) >= 1);
  const total = rows.reduce((n, r) => n + (Number(r.qty) || 0), 0);

  if (editing || (editable && !t.items.length)) {
    return (
      <div className="subcard">
        <h3 className="sub">Items on the bid</h3>
        <p className="hint" style={{ margin: '0 0 8px' }}>One row per item from the bid. Cost and quoted prices are entered per unit for each.</p>
        <div className="tw" style={{ margin: '0 -20px 10px' }}>
          <table>
            <thead><tr><th style={{ width: 40 }}>No.</th><th>Item</th><th style={{ width: 110 }}>Unit</th><th style={{ width: 120 }} className="num">Qty</th><th style={{ width: 48 }} /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  <td><input className="cin" aria-label={`Item ${i + 1}`} value={r.item} maxLength={300} placeholder="e.g. FPV drone with controller" onChange={(e) => set(i, 'item', e.target.value)} /></td>
                  <td><input className="cin" aria-label={`Unit ${i + 1}`} value={r.unit} maxLength={20} onChange={(e) => set(i, 'unit', e.target.value)} /></td>
                  <td><input className="cin" aria-label={`Quantity ${i + 1}`} type="number" min={1} value={r.qty} onChange={(e) => set(i, 'qty', e.target.value)} /></td>
                  <td>
                    <button type="button" className="btn ghost sm" aria-label={`Remove item ${i + 1}`} disabled={rows.length === 1}
                      onClick={() => setRows(rows.filter((_, j) => j !== i))}><IconTrash className="i" stroke={1.8} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn sm" onClick={() => setRows([...rows, { id: undefined, item: '', unit: 'Nos', qty: '' }])}><IconPlus className="i" stroke={2} /> Add row</button>
        <Footer error={error} busy={busy} label="Save items" disabled={!valid} note={`Total quantity ${total}`}
          onClick={() => run(() => api(`/tenders/${t.id}/items`, { method: 'PUT', body: { items: rows.map((r) => ({ id: r.id, item: r.item.trim(), unit: r.unit.trim() || 'Nos', qty: Number(r.qty) })) } }), 'Items saved')}>
          {t.items.length > 0 && <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>}
        </Footer>
      </div>
    );
  }
  if (!t.items.length) return null;
  return (
    <div className="subcard">
      <h3 className="sub">Items on the bid</h3>
      <ItemsTable t={t} />
      {editable && <div className="row" style={{ justifyContent: "flex-end", marginTop: 12, position: "relative", zIndex: 1 }}><button type="button" className="btn sm" onClick={() => setEditing(true)}>Change items</button></div>}
    </div>
  );
}

/** Items with whichever per-unit prices this user may see (the API removes the rest). */
export function ItemsTable({ t }: { t: Tender }) {
  const showCost = t.items.some((i) => i.costPerUnit != null);
  const showQuoted = t.items.some((i) => i.quotedPerUnit != null);
  const showFinal = t.items.some((i) => i.finalPerUnit != null);
  return (
    <div className="tw">
      <table>
        <thead>
          <tr>
            <th style={{ width: 40 }}>No.</th><th>Item</th><th>Unit</th><th className="num">Qty</th>
            {showCost && <th className="num">Cost / unit</th>}{showQuoted && <th className="num">Quoted / unit</th>}{showFinal && <th className="num">Final / unit</th>}
          </tr>
        </thead>
        <tbody>
          {t.items.map((i, n) => (
            <tr key={i.id}>
              <td className="muted">{n + 1}</td><td>{i.item}</td><td>{i.unit}</td><td className="num">{i.qty}</td>
              {showCost && <td className="num">{inr(i.costPerUnit)}</td>}{showQuoted && <td className="num">{inr(i.quotedPerUnit)}</td>}{showFinal && <td className="num">{inr(i.finalPerUnit)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Per-unit price inputs for steps 3 (cost) and 4 (quoted). Returns the rows and the worked-out total. */
export function usePerItem(t: Tender, field: 'costPerUnit' | 'quotedPerUnit') {
  const [prices, setPrices] = useState<Record<string, string>>(Object.fromEntries(t.items.map((i) => [i.id, i[field] ?? ''])));
  const total = t.items.reduce((s, i) => s + (Number(prices[i.id]) || 0) * i.qty, 0);
  const complete = t.items.length > 0 && t.items.every((i) => Number(prices[i.id]) > 0);
  const bad = t.items.some((i) => prices[i.id] && amountError(prices[i.id]!));
  const body = t.items.map((i) => ({ itemId: i.id, perUnit: Number(prices[i.id]) }));
  const table = (label: string) => (
    <div className="tw" style={{ margin: '0 -20px 12px' }}>
      <table>
        <thead><tr><th style={{ width: 40 }}>No.</th><th>Item</th><th className="num">Qty</th><th style={{ width: 200 }}>{label} per unit (₹)</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {t.items.map((i, n) => (
            <tr key={i.id}>
              <td className="muted">{n + 1}</td><td>{i.item}</td><td className="num">{i.qty} {i.unit}</td>
              <td><input className="cin" type="number" min={1} inputMode="numeric" aria-label={`${label} per unit, ${i.item}`} value={prices[i.id] ?? ''}
                onChange={(e) => setPrices({ ...prices, [i.id]: e.target.value })} /></td>
              <td className="num">{Number(prices[i.id]) > 0 ? inr(Math.round(Number(prices[i.id]) * i.qty * 100) / 100) : '—'}</td>
            </tr>
          ))}
          <tr><td /><td className="t">Total</td><td /><td /><td className="num t">{inr(Math.round(total * 100) / 100)}</td></tr>
        </tbody>
      </table>
    </div>
  );
  return { has: t.items.length > 0, total, complete, bad, body, table };
}

// ───────────── Corrigenda ─────────────

export function CorrigendaCard({ t, reload }: Props) {
  const { can } = useAuth();
  const canAdd = t.state === 'OPEN' && t.currentStep <= 9 && can('bid_upload.edit');
  const [adding, setAdding] = useState(false);
  if (!t.corrigenda.length && !canAdd) return null;
  const files = t.documents.filter((d) => d.type === 'CORRIGENDUM');
  const n = t.corrigenda.length;
  const specChanged = t.corrigenda.some((c) => c.specChanged);
  return (
    <div className={`card cg-card${n ? ' has' : ''}`}>
      <div className="cg-head">
        <IconFileAlert className="cg-ic" size={18} stroke={1.8} />
        <div className="cg-t">
          <b>Corrigenda</b>
          <small>{n ? `${n} change${n === 1 ? '' : 's'} published by the buyer${specChanged ? ' · spec changed, recheck with Tech' : ''}` : 'Changes the buyer publishes on GeM. None so far.'}</small>
        </div>
        {n > 0 && <span className="cg-count">{n}</span>}
        {canAdd && <button type="button" className="btn sm" onClick={() => setAdding(true)}><IconPlus className="i" stroke={2} /> Add corrigendum</button>}
      </div>
      {n > 0 && (
        <div className="tw">
          <table>
            <thead><tr><th>Issued</th><th>What changed</th><th>New Bid Submission Deadline</th><th>Spec changed</th></tr></thead>
            <tbody>
              {t.corrigenda.map((c) => (
                <tr key={c.id}>
                  <td>{fmtDate(c.issuedOn)}</td><td className="wrap">{c.summary}</td><td>{c.newBidEnd ? fmtDateTime(c.newBidEnd) : '—'}</td>
                  <td>{c.specChanged ? <span className="pill p-warn">Yes</span> : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {files.length > 0 && <div style={{ marginTop: 12 }}><DocList tender={t} docs={files} empty="" canRemove={canAdd} onChanged={reload} /></div>}
      {canAdd && <div className="cg-up"><DocUploader tender={t} type="CORRIGENDUM" label="Attach the corrigendum PDF" onDone={reload} /></div>}
      {adding && <CorrigendumDialog t={t} reload={reload} onClose={() => setAdding(false)} />}
    </div>
  );
}

function CorrigendumDialog({ t, reload, onClose }: Props & { onClose: () => void }) {
  const [issuedOn, setIssuedOn] = useState(toIstInput(new Date().toISOString(), 'date'));
  const [summary, setSummary] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [newOpen, setNewOpen] = useState('');
  const [spec, setSpec] = useState(false);
  const { busy, error, run } = useSave(reload);
  return (
    <Dialog title="Add Corrigendum" onClose={onClose}>
      <div className="form">
        <Field label="Issued on" required type="date" value={issuedOn} onChange={setIssuedOn} />
        <Field label="What changed" required full textarea value={summary} onChange={setSummary} maxLength={2000} />
        <Field label="New Bid Submission Deadline" type="datetime-local" value={newEnd} onChange={setNewEnd} hint="Moves the bid's closing date and its reminders." />
        <Field label="New Bid Live Date and Time" type="datetime-local" value={newOpen} onChange={setNewOpen} />
        <label className="full row" style={{ gap: 8, gridColumn: "1 / -1" }}><input type="checkbox" checked={spec} onChange={(e) => setSpec(e.target.checked)} /> The tech spec changed (sends the bid back to Tech for feasibility if it is before applying)</label>
      </div>
      <Footer error={error} busy={busy} label="Save corrigendum" disabled={!issuedOn || summary.trim().length < 3}
        onClick={async () => {
          const ok = await run(() => api(`/tenders/${t.id}/corrigenda`, {
            body: { issuedOn: fromIstInput(issuedOn), summary: summary.trim(), newBidEnd: fromIstInput(newEnd), newBidOpening: fromIstInput(newOpen), specChanged: spec },
          }), 'Corrigendum saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

// ───────────── Step 8 · buyer queries ─────────────

export function QueriesCard({ t, reload, panel }: Props & { panel?: boolean }) {
  const { can, user } = useAuth();
  const people = useEmployees();
  const canAdd = t.state === 'OPEN' && t.currentStep >= 4 && t.currentStep <= 9 && can('tec_outcome.edit');
  const [adding, setAdding] = useState(false);
  const [replying, setReplying] = useState<string | null>(null);
  if (!t.queries) return null; // not for this role
  if (!t.queries.length && !canAdd && !panel) return null;
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? '—';
  const now = Date.now();
  const head = panel ? (
    <div className="ap-ph">
      <div><h3>Clarification Queries</h3><p>Buyer queries, each a task for its owner. Reply due 2 days from receipt by default.</p></div>
      {canAdd && <button type="button" className="btn pri sm" onClick={() => setAdding(true)}><IconPlus className="i" stroke={2} /> Add query</button>}
    </div>
  ) : (
    <h2>Clarification Queries <small>Reply due in 2 days from receipt; each query is a task for its owner</small>
      {canAdd && <button type="button" className="btn sm" onClick={() => setAdding(true)}>Add query</button>}</h2>
  );
  return (
    <div className={panel ? '' : 'card'}>
      {head}
      <div className={panel ? 'bp-tw' : 'tw'}>
        <table className={panel ? 'bp-table' : undefined}>
          <thead><tr><th>Query</th><th>Received on</th><th>Assigned to</th><th>Reply due</th><th>Status</th><th className="r">Action</th></tr></thead>
          <tbody>
            {t.queries.length ? t.queries.map((q, i) => {
              const late = !q.repliedAt && new Date(q.replyDue).getTime() < now;
              const mine = q.ownerId === user?.id || can('tec_outcome.edit') || can('tech_review.edit');
              return (
                <tr key={q.id}>
                  <td className="wrap" style={{ maxWidth: 420 }}><b>Q{String(i + 1).padStart(2, '0')}</b> · {q.question}{q.reply && <div className="hint" style={{ marginTop: 4 }}>Reply: {q.reply}</div>}</td>
                  <td>{fmtDateTime(q.receivedAt)}</td>
                  <td>{nameOf(q.ownerId)}</td>
                  <td>{fmtDateTime(q.replyDue)}</td>
                  <td><span className={`bp-st ${q.repliedAt ? 'good' : late ? 'bad' : 'pending'}`}><i />{q.repliedAt ? `Replied ${fmtDate(q.repliedAt)}` : late ? 'Overdue' : 'Open'}</span></td>
                  <td className="r">{!q.repliedAt && mine && t.state === 'OPEN' ? <button type="button" className="linkish" onClick={() => setReplying(q.id)}>Record reply<Arr up /></button> : '—'}</td>
                </tr>
              );
            }) : <tr><td colSpan={6} className="so-empty">No queries from the buyer.</td></tr>}
          </tbody>
        </table>
      </div>
      {adding && <QueryDialog t={t} reload={reload} onClose={() => setAdding(false)} />}
      {replying && <ReplyDialog t={t} reload={reload} queryId={replying} onClose={() => setReplying(null)} />}
    </div>
  );
}

function QueryDialog({ t, reload, onClose }: Props & { onClose: () => void }) {
  const people = useEmployees();
  const [receivedAt, setReceivedAt] = useState(toIstInput(new Date().toISOString(), 'datetime-local'));
  const [question, setQuestion] = useState('');
  const [replyDue, setReplyDue] = useState('');
  const [ownerId, setOwnerId] = useState(t.ownerId ?? '');
  const { busy, error, run } = useSave(reload);
  return (
    <Dialog title="Add Clarification Query" onClose={onClose}>
      <div className="form">
        <Field label="Received" required type="datetime-local" value={receivedAt} onChange={setReceivedAt} />
        <Field label="Reply due" type="datetime-local" value={replyDue} onChange={setReplyDue} hint="Leave empty for 2 days after receipt." />
        <Field label="Question from the buyer" required full textarea value={question} onChange={setQuestion} maxLength={2000} />
        <div className="field">
          <label htmlFor="q-owner">Who replies</label>
          <select id="q-owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">Bid owner</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.name})</option>)}
          </select>
          <span className="hint">Pick someone from Tech for technical points.</span>
        </div>
      </div>
      <Footer error={error} busy={busy} label="Save query" disabled={!receivedAt || question.trim().length < 3}
        onClick={async () => {
          const ok = await run(() => api(`/tenders/${t.id}/queries`, {
            body: { receivedAt: fromIstInput(receivedAt), question: question.trim(), replyDue: fromIstInput(replyDue), ownerId: ownerId || undefined },
          }), 'Query saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

function ReplyDialog({ t, reload, queryId, onClose }: Props & { queryId: string; onClose: () => void }) {
  const [reply, setReply] = useState('');
  const { busy, error, run } = useSave(reload);
  const q = t.queries?.find((x) => x.id === queryId);
  return (
    <Dialog title="Reply to Query" onClose={onClose}>
      {q && <p className="muted" style={{ marginTop: 0 }}>{q.question}</p>}
      <Field label="Our reply (as sent on GeM)" required full textarea value={reply} onChange={setReply} maxLength={4000} />
      <Footer error={error} busy={busy} label="Mark as replied" disabled={reply.trim().length < 3}
        onClick={async () => {
          const ok = await run(() => api(`/tenders/${t.id}/queries/${queryId}`, { method: 'PATCH', body: { reply: reply.trim() } }), 'Reply saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

// ───────────── Step 8 · representation ─────────────

const REP_LABEL = { PENDING: 'Pending', ACCEPTED: 'Accepted', REJECTED: 'Rejected', NOT_FILED: 'Not filed' } as const;

export function RepresentationCard({ t, reload }: Props) {
  const { can } = useAuth();
  const r = t.representation;
  const [filedOn, setFiledOn] = useState(toIstInput(r?.filedOn ?? new Date().toISOString(), 'date'));
  const { busy, error, run } = useSave(reload);
  if (!r) return null;
  const pending = r.outcome === 'PENDING' && t.state === 'OPEN';
  const canEdit = pending && can('tec_outcome.edit');
  const letters = t.documents.filter((d) => d.type === 'REPRESENTATION_LETTER');
  const post = (outcome: keyof typeof REP_LABEL) => run(() => api(`/tenders/${t.id}/representation`, { body: { outcome, filedOn: fromIstInput(filedOn) } }), 'Representation saved');
  return (
    <div className={`subcard hl-sec${r?.outcome === 'PENDING' || !r ? ' warn' : ''}`}>
      <h3 className="sub">Representation against the disqualification</h3>
      <dl className="facts">
        <Fact t="Disqualified on" v={fmtDate(r.disqualifiedOn)} />
        <Fact t="Reason" v={r.reason} />
        <Fact t="Representation deadline" v={r.deadline ? fmtDateTime(r.deadline) : null} />
        <Fact t="Filed" v={r.filedOn ? fmtDate(r.filedOn) : null} />
        <Fact t="Outcome" v={<span className={`pill ${r.outcome === 'ACCEPTED' ? 'p-good' : r.outcome === 'PENDING' ? 'p-warn' : 'p-bad'}`}>{REP_LABEL[r.outcome]}</span>} />
        <Fact t="Bid status" v={pending ? 'Stays open while the representation is pending' : r.outcome === 'ACCEPTED' ? 'Qualified: on to final bidding' : 'Disqualified'} />
      </dl>
      <div style={{ marginTop: 12 }}>
        <DocList tender={t} docs={letters} empty="No representation letter attached" canRemove={canEdit} onChanged={reload} />
        {canEdit && <div style={{ marginTop: 8 }}><DocUploader tender={t} type="REPRESENTATION_LETTER" onDone={reload} /></div>}
      </div>
      {canEdit && (
        <>
          <div className="form" style={{ marginTop: 12 }}><Field label="Filed on" type="date" value={filedOn} onChange={setFiledOn} /></div>
          {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
          <div className="row end">
            <button type="button" className="btn" disabled={busy} onClick={() => post('NOT_FILED')}>Not filed</button>
            {!r.filedOn && <button type="button" className="btn" disabled={busy || !filedOn} onClick={() => post('PENDING')}>Mark as filed</button>}
            <button type="button" className="btn danger" disabled={busy} onClick={() => post('REJECTED')}>Rejected</button>
            <button type="button" className="btn pri" disabled={busy} onClick={() => post('ACCEPTED')}>Accepted: we qualify</button>
          </div>
        </>
      )}
    </div>
  );
}

// ───────────── Step 9 · reverse auction ─────────────

export function RaCard({ t, reload }: Props) {
  const { can } = useAuth();
  const ra = t.raResult;
  const canEdit = t.state === 'OPEN' && t.currentStep === 9 && can('final_prices.edit');
  const [editing, setEditing] = useState(false);
  const [at, setAt] = useState(toIstInput(ra?.at, 'datetime-local'));
  const [made, setMade] = useState<'' | 'yes' | 'no'>(ra?.madeRa == null ? '' : ra.madeRa ? 'yes' : 'no');
  const [start, setStart] = useState(ra?.startPrice ?? '');
  const [final, setFinal] = useState(ra?.finalPrice ?? '');
  const [rank, setRank] = useState(ra?.closingRank ? String(ra.closingRank) : '');
  const { busy, error, run } = useSave(() => { setEditing(false); reload(); });
  if (!t.reverseAuction && !ra) return null; // the bid has no RA
  const raForm = (
    <>
        <div className="form">
          <Field label="RA date and time" type="datetime-local" value={at} onChange={setAt} />
          <div className="field">
            <label htmlFor="ra-made">Were we in the RA?</label>
            <select id="ra-made" value={made} onChange={(e) => setMade(e.target.value as typeof made)}>
              <option value="">Not known yet</option><option value="yes">Yes</option><option value="no">No (eliminated as H1)</option>
            </select>
          </div>
          {made === 'yes' && (
            <>
              <Field label="Our start price (₹)" type="number" min={1} value={start} onChange={setStart} error={start ? amountError(start) : ''} />
              <Field label="Our final RA price (₹)" type="number" min={1} value={final} onChange={setFinal} error={final ? amountError(final) : ''} />
              <Field label="Closing rank" type="number" min={1} value={rank} onChange={setRank} hint="1 = L1" />
            </>
          )}
        </div>
        <Footer error={error} busy={busy} label="Save RA"
          onClick={() => run(() => api(`/tenders/${t.id}/ra`, {
            method: 'PUT',
            body: { at: fromIstInput(at), madeRa: made === '' ? undefined : made === 'yes', startPrice: start ? Number(start) : undefined, finalPrice: final ? Number(final) : undefined, closingRank: rank ? Number(rank) : undefined },
          }), 'RA saved')}>
          {ra && <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>}
        </Footer>
    </>
  );
  if (canEdit && !ra) {
    return (
      <div className="subcard hl-sec warn">
        <h3 className="sub">Reverse auction</h3>
        {raForm}
      </div>
    );
  }
  return (
    <div className={`subcard hl-sec${ra ? ' ok' : ''}`}>
      <h3 className="sub">Reverse auction</h3>
      {ra ? (
        <dl className="facts">
          <Fact t="RA date" v={ra.at ? fmtDateTime(ra.at) : null} />
          <Fact t="We were in the RA" v={ra.madeRa == null ? null : ra.madeRa ? 'Yes' : 'No'} />
          <Fact t="Start price" v={inr(ra.startPrice)} />
          <Fact t="Final RA price" v={inr(ra.finalPrice)} />
          <Fact t="Closing rank" v={ra.closingRank ? `L${ra.closingRank}` : null} />
        </dl>
      ) : <p className="muted" style={{ margin: 0 }}>The bid has a reverse auction; details are entered at final bidding.</p>}
      {canEdit && ra && <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}><button type="button" className="btn sm" onClick={() => setEditing(true)}>Change</button></div>}
      {canEdit && ra && editing && <Dialog title="Change reverse auction" wide onClose={() => setEditing(false)}>{raForm}</Dialog>}
    </div>
  );
}

// ───────────── Step 10 · matching offer ─────────────

const PREF = { MSE: 'MSE purchase preference', MII_CLASS1: 'Make in India Class-1' } as const;

export function MatchingOfferCard({ t, reload }: Props) {
  const { can } = useAuth();
  const m = t.matchingOffer;
  const us = t.competitors.find((c) => c.isUs);
  const canRecord = can('final_prices.edit') && !m && t.state === 'LOST' && t.lossCategory === 'PRICE' && !!us?.rank && us.rank >= 2 && us.rank <= 3;
  const canDecide = can('final_prices.edit') && can('act_matching.view') && !!m && !m.decision && t.state === 'OPEN';
  const [adding, setAdding] = useState(false);
  const [qty, setQty] = useState('');
  const { busy, error, run } = useSave(reload);
  if (!m && !canRecord) return null;
  return (
    <div className={`subcard hl-sec${m ? ' ok' : ' warn'}`}>
      <h3 className="sub">Matching offer</h3>
      {!m && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>We were L{us?.rank}. If the buyer offers part of the quantity at L1&apos;s price (MSE or Make in India Class-1 preference), record it here; the bid reopens until we answer.</p>
          <button type="button" className="btn" onClick={() => setAdding(true)}>Record matching offer</button>
        </>
      )}
      {m && (
        <dl className="facts">
          <Fact t="Received" v={fmtDate(m.receivedOn)} />
          <Fact t="Preference" v={PREF[m.preference]} />
          <Fact t="Price to match" v={inr(m.priceToMatch)} />
          <Fact t="Respond by" v={fmtDateTime(m.respondBy)} />
          <Fact t="Our answer" v={m.decision ? (m.decision === 'ACCEPT' ? `Accepted · ${m.quantityAwarded ?? '—'} units` : 'Declined') : <span className="pill p-warn">Waiting</span>} />
        </dl>
      )}
      {canDecide && (
        <>
          <div className="form" style={{ marginTop: 12 }}>
            <Field label="Quantity awarded (if accepted)" type="number" min={1} max={t.quantity ?? undefined} value={qty} onChange={setQty} />
          </div>
          {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
          <div className="row end">
            <button type="button" className="btn danger" disabled={busy} onClick={() => run(() => api(`/tenders/${t.id}/matching-offer/decision`, { body: { decision: 'DECLINE' } }), 'Matching offer declined')}>Decline</button>
            <button type="button" className="btn pri" disabled={busy || !(Number(qty) >= 1)}
              onClick={() => run(() => api(`/tenders/${t.id}/matching-offer/decision`, { body: { decision: 'ACCEPT', quantityAwarded: Number(qty) } }), 'Won by matching L1')}>Accept and match L1</button>
          </div>
        </>
      )}
      {adding && <MatchingDialog t={t} reload={reload} onClose={() => setAdding(false)} />}
    </div>
  );
}

function MatchingDialog({ t, reload, onClose }: Props & { onClose: () => void }) {
  const l1 = t.competitors.find((c) => c.rank === 1);
  const [receivedOn, setReceivedOn] = useState(toIstInput(new Date().toISOString(), 'date'));
  const [pref, setPref] = useState<'MSE' | 'MII_CLASS1'>('MSE');
  const [price, setPrice] = useState(l1?.finalPrice ?? '');
  const [respondBy, setRespondBy] = useState('');
  const { busy, error, run } = useSave(reload);
  return (
    <Dialog title="Record Matching Offer" onClose={onClose}>
      <div className="form">
        <Field label="Received on" required type="date" value={receivedOn} onChange={setReceivedOn} />
        <div className="field">
          <label htmlFor="mo-pref" className="req">Preference</label>
          <select id="mo-pref" value={pref} onChange={(e) => setPref(e.target.value as typeof pref)}>
            <option value="MSE">{PREF.MSE}</option><option value="MII_CLASS1">{PREF.MII_CLASS1}</option>
          </select>
        </div>
        <Field label="Price to match (₹)" required type="number" min={1} value={price} onChange={setPrice} error={price ? amountError(price) : ''} hint="L1's price" />
        <Field label="Respond by" required type="datetime-local" value={respondBy} onChange={setRespondBy} />
      </div>
      <Footer error={error} busy={busy} label="Save matching offer" disabled={!receivedOn || !price || !!amountError(price) || !respondBy}
        onClick={async () => {
          const ok = await run(() => api(`/tenders/${t.id}/matching-offer`, {
            body: { receivedOn: fromIstInput(receivedOn), preference: pref, priceToMatch: Number(price), respondBy: fromIstInput(respondBy) },
          }), 'Matching offer saved');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

// ───────────── Close early: no-bid (with category) and cancelled by the buyer (with date) ─────────────

export function NoBidDialog({ t, reload, onClose }: Props & { onClose: () => void }) {
  const [category, setCategory] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, run } = useSave(reload);
  return (
    <Dialog title="Mark as No-bid" onClose={onClose}>
      <p style={{ marginTop: 0, color: 'var(--muted)' }}>The bid closes and stays in the records with your reason. Reports group no-bids by category.</p>
      <div className="form">
        <div className="field">
          <label htmlFor="nb-cat" className="req">Category</label>
          <select id="nb-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Choose…</option>
            {Object.entries(NO_BID_CATEGORY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <Field label="Reason" required full textarea value={reason} onChange={setReason} maxLength={1000} />
      </div>
      <Footer error={error} busy={busy} label="Mark as no-bid" disabled={!category || reason.trim().length < 3}
        onClick={async () => {
          const ok = await run(() => api(`/tenders/${t.id}/no-bid`, { body: { reason: reason.trim(), category } }), 'Marked as no-bid');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

export function CancelDialog({ t, reload, onClose }: Props & { onClose: () => void }) {
  const [on, setOn] = useState(toIstInput(new Date().toISOString(), 'date'));
  const [reason, setReason] = useState('');
  const { busy, error, run } = useSave(reload);
  return (
    <Dialog title="Cancelled by the Buyer" onClose={onClose}>
      <p style={{ marginTop: 0, color: 'var(--muted)' }}>A final status, not a loss. Scheduled meetings and reminders are cancelled too.</p>
      <div className="form">
        <Field label="Cancelled on" required type="date" value={on} onChange={setOn} />
        <Field label="Reason or corrigendum reference" required full textarea value={reason} onChange={setReason} maxLength={1000} />
      </div>
      <Footer error={error} busy={busy} label="Mark as cancelled" disabled={!on || reason.trim().length < 3}
        onClick={async () => {
          const ok = await run(() => api(`/tenders/${t.id}/cancel`, { body: { reason: reason.trim(), cancelledOn: fromIstInput(on) } }), 'Marked as cancelled');
          if (ok) onClose();
        }} />
    </Dialog>
  );
}

// ───────────── Step 4 · company documents on the application ─────────────

interface AttachedDoc { id: string; type: CompanyDocType; title: string; number: string | null; validUntil: string | null; fileName: string; status: DocStatus; daysLeft: number | null }

/** Company documents attached to this application, and the picker (expired ones can't be picked). */
export function CompanyDocsOnBid({ t, editable, onCount, panel }: { t: Tender; editable: boolean; onCount?: (n: number) => void; panel?: boolean }) {
  const { can } = useAuth();
  const { data, error, reload } = useLoad<AttachedDoc[]>(can('apply.view') ? `/tenders/${t.id}/company-documents` : null);
  const [picking, setPicking] = useState(false);
  const canPick = editable && can('company_docs.view');
  useEffect(() => { if (data) onCount?.(data.length); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!can('apply.view')) return null;
  return (
    <div className={panel ? 'ap-panel' : 'subcard'}>
      {panel ? (
        <div className="ap-ph">
          <div><h3>Company Documents</h3><p>Reuse approved records: Udyam/MSE, DPIIT, MII Class-1, ISO, OEM authorisation…</p></div>
          {canPick && <button type="button" className="btn sm" onClick={() => setPicking(true)}><IconPlus className="i" stroke={2} /> Attach from library</button>}
        </div>
      ) : <h3 className="sub">From Company Documents <span className="hint">· Udyam/MSE, DPIIT (EMD exemption), MII Class-1, ISO, OEM authorisation…</span></h3>}
      {error && <div className="alert bad">{error}</div>}
      {data && !data.length && <p className="muted" style={{ margin: '0 0 8px' }}>None attached yet.</p>}
      {!!data?.length && (
        <ul className="list">
          {data.map((d) => (
            <li key={d.id}>
              <div className="grow"><b>{d.title}</b><span>{COMPANY_DOC_LABEL[d.type]}{d.number ? ` · ${d.number}` : ''}{d.validUntil ? ` · valid until ${fmtDate(d.validUntil)}` : ''}</span></div>
              <StatusPill status={d.status} daysLeft={d.daysLeft} />
              <button type="button" className="btn ghost sm" onClick={() => openCompanyDoc(`/tenders/${t.id}/company-documents/${d.id}/link`)}>Preview</button>
              {editable && (
                <button type="button" className="btn ghost sm" aria-label={`Remove ${d.title}`}
                  onClick={async () => { await api(`/tenders/${t.id}/company-documents/${d.id}`, { method: 'DELETE' }).catch((e) => window.alert((e as Error).message)); reload(); }}>
                  <IconTrash className="i" stroke={1.8} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canPick && !panel && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setPicking(true)}><IconPlus className="i" stroke={2} /> Attach from Company documents</button>}
      {picking && <PickCompanyDocs t={t} attached={(data ?? []).map((d) => d.id)} onClose={() => setPicking(false)} onDone={() => { setPicking(false); reload(); }} />}
    </div>
  );
}

function PickCompanyDocs({ t, attached, onClose, onDone }: { t: Tender; attached: string[]; onClose: () => void; onDone: () => void }) {
  const { data, error: loadError } = useLoad<CompanyDoc[]>('/company-documents');
  const [ids, setIds] = useState<string[]>([]);
  const { busy, error, run } = useSave(onDone);
  const list = (data ?? []).filter((d) => !attached.includes(d.id));
  return (
    <Dialog title="Attach Company Documents" onClose={onClose} wide>
      {loadError && <div className="alert bad">{loadError}</div>}
      {data && !list.length && <p className="muted">Nothing more to attach. Add documents under Company Documents.</p>}
      <ul className="list">
        {list.map((d) => {
          const expired = d.status === 'EXPIRED';
          return (
            <li key={d.id}>
              <input type="checkbox" aria-label={`Attach ${d.title}`} disabled={expired} checked={ids.includes(d.id)}
                onChange={(e) => setIds(e.target.checked ? [...ids, d.id] : ids.filter((x) => x !== d.id))} />
              <div className="grow"><b>{d.title}</b><span>{COMPANY_DOC_LABEL[d.type]}{d.number ? ` · ${d.number}` : ''}{expired ? ' · expired: upload the renewed one first' : ''}</span></div>
              <StatusPill status={d.status} daysLeft={d.daysLeft} />
            </li>
          );
        })}
      </ul>
      <Footer error={error} busy={busy} label={`Attach ${ids.length || ''}`.trim()} disabled={!ids.length}
        onClick={() => run(() => api(`/tenders/${t.id}/company-documents`, { body: { ids } }), 'Documents attached')}>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </Footer>
    </Dialog>
  );
}

// ───────────── Gate passes: ID on file for TEC / ATP attendees ─────────────

export interface PassPerson { userId: string | null; name: string; side?: string; status: 'ON_FILE' | 'MISSING' | 'UNKNOWN' }

/** "ID for entry pass" per attendee, and Send IDs to the buyer (Sales can send but never open them). */
export function EntryPassTable({ people, tenderId, supplyOrderId, bare }: { people: PassPerson[]; tenderId?: string; supplyOrderId?: string; bare?: boolean }) {
  const { can } = useAuth();
  const [sending, setSending] = useState(false);
  const canSend = can('entry_pass.view') || can('employee_docs.edit');
  const q = tenderId ? `tenderId=${tenderId}` : supplyOrderId ? `supplyOrderId=${supplyOrderId}` : '';
  const { data: sentRows, reload: reloadSent } = useLoad<SentRow[]>(canSend && q && people.length ? `/employee-documents/sent?${q}` : null);
  const sent = new Map((sentRows ?? []).map((r) => [r.userId, r]));
  if (!people.length) return null;
  const pill = { ON_FILE: ['Aadhaar on file', 'st-green'], MISSING: ['Aadhaar missing', 'st-red'], UNKNOWN: ['No login: not tracked', 'st-grey'] } as const;
  const sides = people.some((p) => p.side);
  const body = (
    <>
      <div className="bp-tw">
        <table className="bp-table ep-table">
          <colgroup><col className="c-no" />{sides && <col className="c-side" />}<col /><col className="c-id" />{canSend && <col />}</colgroup>
          <thead><tr><th>No.</th>{sides && <th>Side</th>}<th>Person</th><th>Aadhaar</th>{canSend && <th>Sent to buyer</th>}</tr></thead>
          <tbody>
            {people.map((p, i) => (
              <tr key={`${p.userId ?? p.name}-${i}`}>
                <td className="muted">{i + 1}</td>{sides && <td>{p.side ?? ''}</td>}<td>{p.name}</td>
                <td><span className={`st ${pill[p.status][1]}`}>{pill[p.status][0]}</span></td>
                {canSend && <td>{p.userId && sent.get(p.userId) ? <SentNote r={sent.get(p.userId)!} /> : <span className="muted">Not sent</span>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canSend && people.some((p) => p.status === 'ON_FILE') && (
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
          <button type="button" className="btn sm" onClick={() => setSending(true)}>
            {people.filter((p) => p.status === 'ON_FILE').every((p) => p.userId && sent.has(p.userId)) ? 'Send Aadhaar Again' : 'Send Aadhaar to buyer'}
          </button>
        </div>
      )}
      {sending && <SendIdsDialog people={people} sent={sent} tenderId={tenderId} supplyOrderId={supplyOrderId} onClose={() => { setSending(false); reloadSent(); }} />}
    </>
  );
  if (bare) return body;
  return (
    <div className="subcard hl-sec">
      <h3 className="sub">Aadhaar for Entry Pass <span className="hint">· Units ask for attendees&apos; Aadhaar for gate passes. It comes from Employee documents.</span></h3>
      {body}
    </div>
  );
}

interface SentRow { userId: string; at: string; to: string | null; times: number }

function SentNote({ r }: { r: SentRow }) {
  return (
    <span className="ep-sent" title={r.times > 1 ? `Sent ${r.times} times` : undefined}>
      <span className="dot-g" aria-hidden="true" />Sent {fmtDateTime(r.at).replace(' IST', '')}{r.times > 1 ? ` (×${r.times})` : ''}
      {r.to && <small>{r.to}</small>}
    </span>
  );
}

function SendIdsDialog({ people, sent, tenderId, supplyOrderId, onClose }: {
  people: PassPerson[]; sent: Map<string, SentRow>; tenderId?: string; supplyOrderId?: string; onClose: () => void;
}) {
  const ready = people.filter((p) => p.status === 'ON_FILE' && p.userId);
  // People not sent yet are ticked; if everyone was sent already, all are ticked for a resend
  const notYet = ready.filter((p) => !sent.has(p.userId!));
  const [ids, setIds] = useState<string[]>((notYet.length ? notYet : ready).map((p) => p.userId!));
  const again = ready.filter((p) => ids.includes(p.userId!) && sent.has(p.userId!));
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<{ sent: string[]; missing: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const emailErr = to && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim()) ? 'Enter an email address' : '';
  async function send() {
    setBusy(true);
    setError('');
    try {
      setResult(await api<{ sent: string[]; missing: string[] }>('/employee-documents/send', { body: { tenderId, supplyOrderId, userIds: ids, to: to.trim(), note: note.trim() || undefined } }));
      announceSaved('Aadhaar sent');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Send Aadhaar to Buyer" onClose={onClose}>
      {result ? (
        <>
          <div className="alert good">Sent to {to}: {result.sent.join(', ')}.</div>
          {result.missing.length > 0 && <div className="alert warn" style={{ marginTop: 8 }}>No Aadhaar on file for: {result.missing.join(', ')}.</div>}
          <div className="row end"><button type="button" className="btn pri" onClick={onClose}>Done</button></div>
        </>
      ) : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>The ID files are emailed straight to the buyer for the gate pass. You don&apos;t see them; the send is logged.</p>
          {again.length > 0 && (
            <div className="alert warn" role="status">
              Already sent: {again.map((p) => { const r = sent.get(p.userId!)!; return `${p.name} on ${fmtDateTime(r.at)}${r.to ? ` to ${r.to}` : ''}`; }).join('; ')}. Sending again emails them a second time.
            </div>
          )}
          <ul className="list">
            {ready.map((p) => (
              <li key={p.userId}>
                <input type="checkbox" aria-label={`Send ${p.name}`} checked={ids.includes(p.userId!)} onChange={(e) => setIds(e.target.checked ? [...ids, p.userId!] : ids.filter((x) => x !== p.userId))} />
                <div className="grow"><b>{p.name}</b>{sent.has(p.userId!) && <span>Sent {fmtDateTime(sent.get(p.userId!)!.at)}{sent.get(p.userId!)!.to ? ` to ${sent.get(p.userId!)!.to}` : ''}</span>}</div>
              </li>
            ))}
          </ul>
          <div className="form" style={{ marginTop: 12 }}>
            <Field label="Buyer's email" required type="email" full value={to} onChange={setTo} error={emailErr} maxLength={200} />
            <Field label="Note (optional)" full textarea value={note} onChange={setNote} maxLength={1000} />
          </div>
          <Footer error={error} busy={busy} label={again.length ? 'Send Again' : 'Send Aadhaar'} disabled={!ids.length || !to.trim() || !!emailErr} onClick={send}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
          </Footer>
        </>
      )}
    </Dialog>
  );
}
