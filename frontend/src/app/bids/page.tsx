'use client';

import { IconArrowDown, IconArrowUp, IconCheck, IconEye, IconPlus, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { DocList } from '@/components/Documents';
import { ImportBids } from '@/components/ImportBids';
import { NumberCards, SidePanel, type LvCard } from '@/components/ListView';
import { announceSaved, Dialog, ReasonDialog, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { daysLeftLabel, fmtDateTime, fmtShort, initials, inr, isWon, STATE_LABEL, STEP_TITLES, waited, type Tender, type TenderRow } from '@/lib/types';

const STAGE: Record<number, [string, string]> = {
  1: ['Check details', 'st-grey'], 2: ['Tech review', 'st-orange'], 3: ['Cost price', 'st-blue'], 4: ['Apply on GeM', 'st-purple'],
};
/** Every bid's phase and step: Bid (1–4), Evaluation (5–10), Order (11–14), Money (15–16), Paid, or Closed. */
const PHASES = [
  { key: 'bid', label: 'Bid', steps: [1, 2, 3, 4], cls: 'st-purple' },
  { key: 'eval', label: 'Evaluation', steps: [5, 6, 7, 8, 9, 10], cls: 'st-blue' },
  { key: 'order', label: 'Order', steps: [11, 12, 13, 14], cls: 'st-orange' },
  { key: 'money', label: 'Money', steps: [15, 16], cls: 'st-green' },
] as const;
/** Two letters for an avatar: first letters of the first two words, or the first two letters of one word. */
const ini2 = (name: string) => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0]![0]! + w[1]![0]! : (w[0] ?? '?').slice(0, 2)).toUpperCase();
};

/** Short step names so the stage fits on one line in the list. */
const SHORT: Record<number, string> = {
  5: 'Pre-bid', 6: 'TEC team', 7: 'Competitors', 8: 'Qualification', 9: 'RA & final prices', 10: 'Result',
  11: 'Supply order', 12: 'ePBG', 13: 'Delivery', 14: 'ATP', 15: 'CRAC & invoice', 16: 'Payment',
};
const live = (t: TenderRow) => t.state === 'OPEN' || isWon(t.state);
function stageOf(t: TenderRow): { phase: string; label: string; cls: string } {
  if (!live(t)) return { phase: 'Closed', label: STATE_LABEL[t.state], cls: t.state === 'NO_BID' || t.state === 'CANCELLED' ? 'st-grey' : 'st-red' };
  if (t.currentStep > 16) return { phase: 'Done', label: 'Paid', cls: 'st-green' };
  const ph = PHASES.find((x) => (x.steps as readonly number[]).includes(t.currentStep)) ?? PHASES[0];
  return { phase: ph.label, label: t.currentStep <= 4 ? STAGE[t.currentStep]![0] : SHORT[t.currentStep] ?? STEP_TITLES[t.currentStep] ?? '', cls: ph.cls };
}
const phaseKey = (t: TenderRow) => (!live(t) || t.currentStep > 16 ? 'closed' : PHASES.find((x) => (x.steps as readonly number[]).includes(t.currentStep))?.key ?? 'bid');


/** Every bid, in every phase (Bid, Evaluation, Order, Money, Closed), with the stage it is at. List or Kanban. */
export default function BidsPage() {
  const { user, can } = useAuth();
  const router = useRouter();
  const { data, error, reload } = useLoad<TenderRow[]>('/tenders');
  const people = useEmployees();
  const nameOf = (id: string | null | undefined) => (id ? people.find((p) => p.id === id)?.name : undefined);
  /** Who is in charge on the Sales side: the project manager once the TEC team names one, until then the owner. */
  const inCharge = (t: TenderRow) => nameOf(t.projectManagerId) ?? t.owner?.name ?? null;
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [card, setCard] = useState<string | null>(null);
  const [f, setF] = useState({ bidNo: '', customer: '', stage: '', owner: '' });
  const [asc, setAsc] = useState(true);
  const [pageSize, setPageSize] = useState(50);
  const [checked, setChecked] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [noBid, setNoBid] = useState<TenderRow | null>(null);
  const [importing, setImporting] = useState(false);
  // Row actions: 👁 quick view, ✓ feasibility Yes, ✗ no-bid (feasibility No)
  const [peek, setPeek] = useState<string | null>(null);
  const [approve, setApprove] = useState<TenderRow | null>(null);
  const [reject, setReject] = useState<TenderRow | null>(null);
  const canDecide = can('tech_review.edit');

  const bids = useMemo(() => data ?? [], [data]);
  // Owner or co-worker (brief v2 Part C 17): everyone on a bid's team, for the filter
  const team = (t: TenderRow) => {
    const pm = t.projectManagerId && nameOf(t.projectManagerId) ? [{ id: t.projectManagerId, name: nameOf(t.projectManagerId)! }] : [];
    const all = [...(t.owner ? [t.owner] : []), ...pm, ...(t.coWorkers ?? []).map((c) => c.user)];
    return all.filter((p, i) => all.findIndex((x) => x.id === p.id) === i);
  };
  const owners = useMemo(() => {
    const m = new Map<string, { name: string; n: number }>();
    for (const t of bids) for (const p of team(t)) m.set(p.id, { name: p.name, n: (m.get(p.id)?.n ?? 0) + 1 });
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bids, people]);
  // Number cards above the table (brief v2, 8 Dec): no left group-by panel
  const cards: LvCard<TenderRow>[] = [
    { key: 'bid', label: 'Bid', match: (t) => phaseKey(t) === 'bid', tone: 'warn', note: (m) => `${m.filter((t) => t.currentStep === 2 && !t.onHold).length} waiting on Tech · ${m.filter((t) => t.atRisk).length} at risk` },
    { key: 'eval', label: 'Evaluation', match: (t) => phaseKey(t) === 'eval', note: 'Pre-bid to result' },
    { key: 'order', label: 'Order', match: (t) => phaseKey(t) === 'order', note: 'Supply order to ATP' },
    { key: 'money', label: 'Money', match: (t) => phaseKey(t) === 'money', note: 'Invoice and payment' },
    { key: 'closed', label: 'Closed', match: (t) => phaseKey(t) === 'closed', note: 'No-bid, lost, cancelled, paid' },
  ];
  const cardFn = cards.find((c) => c.key === card)?.match ?? (() => true);
  const has = (v: string | null | undefined, q: string) => !q.trim() || !!v?.toLowerCase().includes(q.trim().toLowerCase());
  const shown = bids
    .filter(cardFn)
    .filter((t) => has(t.bidNo, f.bidNo) && (!f.customer.trim() || has(t.customerName, f.customer) || has(t.itemCategory, f.customer)
      || team(t).some((p) => has(p.name, f.customer))))
    .filter((t) => !f.stage || (f.stage === 'closed' ? phaseKey(t) === 'closed' : live(t) && t.currentStep === Number(f.stage)))
    .filter((t) => !f.owner || team(t).some((p) => p.id === (f.owner === 'me' ? user?.id : f.owner)))
    .sort((a, b) => (asc ? 1 : -1) * (a.bidEndDate ?? '9').localeCompare(b.bidEndDate ?? '9'));
  const filterCount = Object.values(f).filter(Boolean).length + (card ? 1 : 0);
  const page = shown.slice(0, pageSize);
  const sel = bids.find((t) => t.id === selected) ?? null;

  return (
    <>
      <div className="lv-head">
        <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
          <h1>Bids</h1>
          <div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
            <button type="button" aria-pressed={view === 'kanban'} onClick={() => setView('kanban')}>Kanban</button>
          </div>
          <span className="hint">A bid number can be uploaded only once</span>
        </div>
        <div className="row">
          {can('act_import.view') && <button type="button" className="btn" onClick={() => setImporting(true)}>Import</button>}
          {can('reports.view') && <Link className="btn" href="/reports">Report</Link>}
          {can('bid_upload.edit') && <Link className="btn pri" href="/tenders/new"><IconPlus className="i" stroke={2} /> Add Bid</Link>}
        </div>
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}

      {view === 'list' ? (
        <div className="lv">
          <NumberCards cards={cards} rows={bids} active={card} onPick={(k) => setCard(card === k ? null : k)} />

          <div className="card lv-main">
            <div className="lv-filters">
              <input aria-label="Bid No" placeholder="Bid No" value={f.bidNo} onChange={(e) => setF({ ...f, bidNo: e.target.value })} />
              <input aria-label="Customer, item or person" placeholder="Customer, item or person" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} />
              <select aria-label="Stage" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>
                <option value="">Stage</option>
                {PHASES.map((ph) => (
                  <optgroup key={ph.key} label={ph.label}>
                    {ph.steps.map((n) => <option key={n} value={n}>{n <= 4 ? STAGE[n]![0] : STEP_TITLES[n]}</option>)}
                  </optgroup>
                ))}
                <option value="closed">Closed</option>
              </select>
              <select aria-label="Owner" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}>
                <option value="">Owner or co-worker</option>
                <option value="me">Mine</option>
                {owners.map(([id, o]) => <option key={id} value={id}>{o.name}</option>)}
              </select>
              <span className="grow" />
              <button type="button" className="btn" disabled={!filterCount} onClick={() => { setF({ bidNo: '', customer: '', stage: '', owner: '' }); setCard(null); }}>
                Filter {filterCount > 0 && <span className="cnt">{filterCount}</span>}
              </button>
              <button type="button" className="btn" aria-label={asc ? 'Sorted soonest first' : 'Sorted latest first'} onClick={() => setAsc(!asc)}>
                {asc ? <IconArrowUp size={14} /> : <IconArrowDown size={14} />} Bid Closes
              </button>
            </div>
            <div className="lv-note">
              {card && (
                <span className="fchip">{cards.find((c) => c.key === card)?.label}
                  <button type="button" aria-label="Clear card filter" onClick={() => setCard(null)}><IconX size={12} stroke={2} /></button>
                </span>
              )}
              All bids, every stage · click a card to filter
            </div>
            {checked.length > 0 && (can('act_bulk.view') || can('act_owner.view')) && <BulkBar ids={checked} onDone={() => { setChecked([]); reload(); }} />}

            {data && !shown.length ? (
              <div className="empty"><h3>No bids here</h3><div>{bids.length ? 'Change the filters to see more.' : 'Upload a bid PDF and its tech spec to start.'}</div></div>
            ) : (
              <table className="lv-table bids-table">
                <thead>
                  <tr>
                    <th style={{ width: 32 }}><input type="checkbox" aria-label="Select all" checked={!!page.length && page.every((t) => checked.includes(t.id))}
                      onChange={(e) => setChecked(e.target.checked ? page.map((t) => t.id) : [])} /></th>
                    <th>Customer</th><th>Item</th><th>Qty</th><th>Stage</th><th>Bid No</th>
                    <th>Bid Closes {asc ? '↑' : '↓'}</th><th className="num">Left</th><th>Sales PM</th><th className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {page.map((t) => (
                    <tr key={t.id} onClick={() => router.push(`/tenders/${t.id}`)}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${t.bidNo}`} checked={checked.includes(t.id)}
                          onChange={(e) => setChecked(e.target.checked ? [...checked, t.id] : checked.filter((x) => x !== t.id))} />
                      </td>
                      <td className="title">
                        <Link href={`/tenders/${t.id}`} onClick={(e) => e.stopPropagation()}>{t.customerName ?? '—'}</Link>
                        <Tags t={t} />
                      </td>
                      <td>{t.itemCategory ?? '—'}</td>
                      <td>{t.quantity ?? '—'}</td>
                      <td>{(() => { const g = stageOf(t); return <span className="stg" title={`${g.phase} · ${g.label}`}><span className={`st ${g.cls}`}>{g.label}</span></span>; })()}</td>
                      <td className="mono">{t.bidNo}</td>
                      <td>{fmtShort(t.bidEndDate)}</td>
                      <td className={`num left ${t.state === 'OPEN' && t.currentStep <= 4 ? t.urgency : ''}`}>
                        {t.daysLeft == null ? '—' : t.daysLeft >= 0 ? `${t.daysLeft} d` : t.state === 'OPEN' && t.currentStep <= 4 ? 'Closed' : <span className="muted">Closed</span>}
                      </td>
                      <td>
                        {inCharge(t) ? (
                          <span className="pm" title={`${inCharge(t)} · ${nameOf(t.projectManagerId) ? 'project manager' : 'owner, no project manager yet'}`} aria-label={inCharge(t)!}>
                            <span className="av sm">{ini2(inCharge(t)!)}</span>
                          </span>
                        ) : <span className="muted">—</span>}
                      </td>
                      <td className="num" onClick={(e) => e.stopPropagation()}>
                        <span className="row-acts">
                          <button type="button" className="ib" data-tip="Preview: quick look at this bid" aria-label={`Preview ${t.bidNo}`} onClick={() => setPeek(t.id)}><IconEye size={16} stroke={1.8} /></button>
                          {canDecide && t.currentStep === 2 && (
                            <>
                              <button type="button" className="ib good" data-tip="Accept: feasibility Yes, moves to cost price" aria-label={`Accept ${t.bidNo}`} onClick={() => setApprove(t)}><IconCheck size={16} stroke={2} /></button>
                              <button type="button" className="ib bad" data-tip="Reject: feasibility No, closes it as no-bid" aria-label={`Reject ${t.bidNo}`} onClick={() => setReject(t)}><IconX size={16} stroke={2} /></button>
                            </>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="lv-foot">
              <div className="seg" role="group" aria-label="Rows per page">
                {[50, 100, 500, 2500].map((n) => <button key={n} type="button" aria-pressed={pageSize === n} onClick={() => setPageSize(n)}>{n}</button>)}
              </div>
              <span className="muted">{page.length} of {shown.length}</span>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="kb" style={{ gridAutoColumns: 'minmax(240px, 1fr)' }}>
            {[...PHASES.map((ph) => ({ key: ph.key, title: ph.label })), { key: 'closed', title: 'Closed' }].map((c) => {
              const cards = shown.filter((t) => phaseKey(t) === c.key);
              return (
                <div key={c.key} className="col">
                  <h3>{c.title}<span className="count">{cards.length}</span></h3>
                  {cards.map((t) => <BidCard key={t.id} t={t} on={selected === t.id} stage={stageOf(t).label} onClick={() => setSelected(selected === t.id ? null : t.id)} />)}
                  {!cards.length && <div className="hint" style={{ padding: 8 }}>Nothing here</div>}
                </div>
              );
            })}
          </div>
          {sel && <BidPanel t={sel} canNoBid={can('bid_upload.edit') && can('act_cancel.view')} onNoBid={() => setNoBid(sel)} />}
        </>
      )}

      {importing && <ImportBids onClose={() => setImporting(false)} onDone={reload} />}
      {peek && (() => {
        const row = bids.find((t) => t.id === peek);
        return row ? (
          <SidePanel onClose={() => setPeek(null)}>
            <QuickView t={row} canNoBid={can('bid_upload.edit') && can('act_cancel.view')} onNoBid={() => setNoBid(row)} />
          </SidePanel>
        ) : null;
      })()}
      {approve && <ApproveDialog t={approve} onClose={() => setApprove(null)} onDone={() => { setApprove(null); reload(); }} />}
      {reject && (
        <ReasonDialog title={`Reject ${reject.bidNo}`} intro="Feasibility No: the bid closes as no-bid, with your reason. Spec rows already entered are kept." label="Reason" action="Reject" danger
          onClose={() => setReject(null)}
          onSubmit={async (reason) => { await api(`/tenders/${reject.id}/review`, { body: { quick: true, decision: 'NO', reason } }); announceSaved('Rejected: marked no-bid'); reload(); }} />
      )}
      {noBid && (
        <ReasonDialog title={`Mark ${noBid.bidNo} as no-bid`} intro="The bid closes and stays in the records with your reason." label="Reason" action="Mark as No-bid" danger
          onClose={() => setNoBid(null)}
          onSubmit={async (reason) => { await api(`/tenders/${noBid.id}/no-bid`, { body: { reason } }); setSelected(null); reload(); }} />
      )}
    </>
  );
}

/** Tags as a second line under the title (no extra columns, so no sideways scrolling). */
function Tags({ t }: { t: TenderRow }) {
  const tags: [string, string][] = [];
  if (t.atRisk) tags.push(['At risk', 'ltag red']);
  if (t.onHold) tags.push(['On hold', 'ltag']);
  if (!tags.length) return null;
  return <span className="tgs">{tags.map(([l, c]) => <span key={l} className={c}>{l}</span>)}</span>;
}

function BidCard({ t, on, stage, onClick }: { t: TenderRow; on: boolean; stage: string; onClick: () => void }) {
  const tags: [string, string][] = [];
  if (t.atRisk) tags.push(['At risk', 'tag bad-solid']);
  if (t.onHold) tags.push(['On hold', 'tag warn']);
  if (t.currentStep === 2 && !t.onHold) tags.push([`Waiting ${waited(t.atStepSince).toLowerCase()}`, 'tag bad']);
  tags.push([stage, 'tag']);
  if (t.currentStep === 4 && t.quotedPrice) tags.push(['Quoted', 'tag good']);
  if (t.reverseAuction) tags.push(['RA', 'tag']);
  return (
    <button type="button" className={`kc bidcard ${on ? 'on' : ''} ${t.atRisk ? 'risk' : ''}`} onClick={onClick} aria-pressed={on}>
      <span className="meta"><span className="mono">{t.bidNo}</span>{t.daysLeft != null && <span className={`left ${t.urgency}`}>{daysLeftLabel(t.daysLeft)}</span>}</span>
      <b>{t.customerName ?? t.itemCategory ?? '—'}</b>
      <span className="muted">{t.itemCategory} × {t.quantity ?? '—'}</span>
      {tags.length > 0 && <span className="tags">{tags.map(([l, c]) => <span key={l} className={c}>{l}</span>)}</span>}
      <span className="meta foot"><span>Closes {fmtShort(t.bidEndDate)}</span>{t.owner && <span className="av sm" title={t.owner.name}>{initials(t.owner.name)}</span>}</span>
    </button>
  );
}

/** ✓ on the list: feasibility Yes without opening the bid (spec rows already entered are kept). */
function ApproveDialog({ t, onClose, onDone }: { t: TenderRow; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    setError('');
    try {
      await api(`/tenders/${t.id}/review`, { body: { quick: true, decision: 'YES' } });
      announceSaved('Accepted: moved to cost price');
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={`Accept ${t.bidNo}`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>Feasibility <b>Yes</b> for {t.itemCategory ?? 'this bid'} × {t.quantity ?? '—'}. It moves to cost price and Tech is told.</p>
      <p className="hint">To record spec requirements one by one, open the bid instead.</p>
      {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy} onClick={go}>{busy && <span className="spin" />} Accept</button>
      </div>
    </Dialog>
  );
}

/** 👁 on the list: the bid at a glance, with its PDF and tech spec to preview. */
function QuickView({ t, canNoBid, onNoBid }: { t: TenderRow; canNoBid: boolean; onNoBid: () => void }) {
  const { data } = useLoad<Tender>(`/tenders/${t.id}`);
  const files = (data?.documents ?? []).filter((d) => d.type === 'BID_DOCUMENT' || d.type === 'TECH_SPEC');
  return (
    <>
      <BidPanel t={t} canNoBid={canNoBid} onNoBid={onNoBid} />
      <div className="card" style={{ marginTop: 12 }}>
        <h2>Bid Files</h2>
        {data ? <DocList tender={t} docs={files} empty="No files" /> : <span className="spin" />}
      </div>
    </>
  );
}

/** The panel under the board: progress, next action and what's blocking it. */
function BidPanel({ t, canNoBid, onNoBid }: { t: TenderRow; canNoBid: boolean; onNoBid: () => void }) {
  const steps = [
    [1, 'Uploaded by Sales'], [2, 'Tech: feasibility'], [3, 'Tech: cost price'], [4, 'Sales: apply with documents and quoted price'],
  ] as const;
  return (
    <div className="card bidpanel">
      <div>
        <div className="mono muted">{t.bidNo}</div>
        <h2 style={{ margin: '2px 0' }}>{t.customerName ?? t.itemCategory}</h2>
        <p className="muted" style={{ margin: '0 0 12px' }}>{t.itemCategory} × {t.quantity ?? '—'}{t.organisation ? ` · ${t.organisation}` : ''}</p>
        <dl className="facts">
          <div><dt>Bid closes</dt><dd>{fmtDateTime(t.bidEndDate)}{t.daysLeft != null && ` (${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'})`}</dd></div>
          <div><dt>EMD</dt><dd>{inr(t.emdAmount)}</dd></div>
          <div><dt>Owner</dt><dd>{t.owner?.name ?? '—'}</dd></div>
        </dl>
      </div>
      <div>
        <div className="eyebrow-sm">Progress</div>
        <ol className="progress">
          {steps.map(([n, label]) => (
            <li key={n} className={n < t.currentStep ? 'done' : n === t.currentStep ? 'now' : ''}>
              <span className="dot">{n < t.currentStep ? <IconCheck size={13} stroke={3} /> : n}</span>{label}
            </li>
          ))}
        </ol>
      </div>
      <div>
        <div className="eyebrow-sm">Next action</div>
        <b className="ink" style={{ display: 'block', margin: '4px 0 8px' }}>{t.next.who}: {t.next.text}</b>
        {t.next.blocked && <div className="alert bad" style={{ marginBottom: 10 }}>{t.next.blocked}</div>}
        {t.atRisk && !t.next.blocked && <div className="alert bad" style={{ marginBottom: 10 }}>Not applied yet, and the bid closes in {t.daysLeft} day{t.daysLeft === 1 ? '' : 's'}.</div>}
        <div className="row">
          <Link className="btn pri" href={`/tenders/${t.id}`}>Open tender</Link>
          {canNoBid && <button type="button" className="btn" onClick={onNoBid}>Mark as No-bid</button>}
        </div>
      </div>
    </div>
  );
}

/**
 * Selected bids (brief v2, Part D): give them a new owner when someone leaves (Admin can switch the
 * person off at the same time), or add a team member to all of them.
 */
function BulkBar({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const { can } = useAuth();
  const people = useEmployees().filter((p) => p.isActive !== false);
  const [ownerId, setOwnerId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [off, setOff] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(fn: () => Promise<string>) {
    setBusy(true);
    setError('');
    try {
      announceSaved(await fn());
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="lv-note bulk">
      <b>{ids.length} selected</b>
      {can('act_owner.view') && (
        <>
          <select aria-label="Team member to add" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">Team member…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.name})</option>)}
          </select>
          <button type="button" className="btn sm" disabled={busy || !memberId} onClick={() => run(async () => {
            const r = await api<{ added: number; name: string }>('/tenders/bulk-team', { body: { ids, userId: memberId } });
            return `${r.name} added to ${r.added} bid(s)`;
          })}><IconPlus size={14} stroke={2} /> Add Team Member</button>
        </>
      )}
      {can('act_bulk.view') && (
        <>
          <span className="muted">or</span>
          <select aria-label="New owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">New owner…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.name})</option>)}
          </select>
          {can('users.edit') && (
            <select aria-label="Also switch off" value={off} onChange={(e) => setOff(e.target.value)}>
              <option value="">Don&apos;t switch anyone off</option>
              {people.filter((p) => p.id !== ownerId).map((p) => <option key={p.id} value={p.id}>Switch off {p.name}</option>)}
            </select>
          )}
          <button type="button" className="btn pri sm" disabled={busy || !ownerId} onClick={() => run(async () => {
            const r = await api<{ changed: number; deactivated: string | null }>('/tenders/bulk-owner', { body: { ids, ownerId, deactivateUserId: off || undefined } });
            return `${r.changed} bid(s) moved${r.deactivated ? `; ${r.deactivated} switched off` : ''}`;
          })}>{busy ? 'Saving…' : 'Change owner'}</button>
        </>
      )}
      {error && <span style={{ color: 'var(--bad)' }}>{error}</span>}
    </div>
  );
}
