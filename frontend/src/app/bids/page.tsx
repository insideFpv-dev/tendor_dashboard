'use client';

import { IconArrowDown, IconArrowUp, IconCheck, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ImportBids } from '@/components/ImportBids';
import { announceSaved, ReasonDialog, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { daysLeftLabel, fmtDateTime, fmtShort, initials, inr, waited, type TenderRow } from '@/lib/types';

const COLUMNS = [
  { step: 1, title: 'Check Details', sub: 'Sales · check what was read and send to Tech' },
  { step: 2, title: 'Tech Review', sub: 'Tech · feasibility' },
  { step: 3, title: 'Cost Price', sub: 'Tech · cost price and BOM' },
  { step: 4, title: 'Apply on GeM', sub: 'Sales · documents and quoted price' },
];
const STAGE: Record<number, [string, string]> = {
  1: ['Check details', 'st-grey'], 2: ['Tech review', 'st-orange'], 3: ['Cost price', 'st-blue'], 4: ['Apply on GeM', 'st-purple'],
};
type Group = { kind: 'stage'; v: number | 'all' } | { kind: 'owner'; v: string } | { kind: 'closing'; v: '7' | '30' | 'overdue' };

/** Relative time since a moment: "5 h", "2 d". */
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 60 ? `${m || 1} m` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

/** Bids before submission (steps 1–4): ERP list view by default, Kanban as the second view. */
export default function BidsPage() {
  const { user, can } = useAuth();
  const router = useRouter();
  const { data, error, reload } = useLoad<TenderRow[]>('/tenders?state=OPEN');
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [group, setGroup] = useState<Group>({ kind: 'stage', v: 'all' });
  const [f, setF] = useState({ bidNo: '', customer: '', stage: '', owner: '' });
  const [asc, setAsc] = useState(true);
  const [pageSize, setPageSize] = useState(20);
  const [checked, setChecked] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [noBid, setNoBid] = useState<TenderRow | null>(null);
  const [importing, setImporting] = useState(false);

  const bids = useMemo(() => (data ?? []).filter((t) => t.currentStep <= 4), [data]);
  const inEvaluation = (data ?? []).filter((t) => t.currentStep > 4).length;
  const owners = useMemo(() => {
    const m = new Map<string, { name: string; n: number }>();
    for (const t of bids) if (t.owner) m.set(t.owner.id, { name: t.owner.name, n: (m.get(t.owner.id)?.n ?? 0) + 1 });
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [bids]);
  const closing = (t: TenderRow, g: '7' | '30' | 'overdue') =>
    t.daysLeft != null && (g === 'overdue' ? t.daysLeft < 0 : g === '7' ? t.daysLeft >= 0 && t.daysLeft <= 7 : t.daysLeft > 7 && t.daysLeft <= 30);
  const inGroup = (t: TenderRow) =>
    group.kind === 'stage' ? group.v === 'all' || t.currentStep === group.v
      : group.kind === 'owner' ? t.owner?.id === group.v : closing(t, group.v);
  const has = (v: string | null | undefined, q: string) => !q.trim() || !!v?.toLowerCase().includes(q.trim().toLowerCase());
  const shown = bids
    .filter(inGroup)
    .filter((t) => has(t.bidNo, f.bidNo) && has(t.customerName, f.customer))
    .filter((t) => !f.stage || t.currentStep === Number(f.stage))
    .filter((t) => !f.owner || (f.owner === 'me' ? t.owner?.id === user?.id : t.owner?.id === f.owner))
    .sort((a, b) => (asc ? 1 : -1) * (a.bidEndDate ?? '9').localeCompare(b.bidEndDate ?? '9'));
  const filterCount = Object.values(f).filter(Boolean).length + (group.kind === 'stage' && group.v === 'all' ? 0 : 1);
  const page = shown.slice(0, pageSize);
  const sel = bids.find((t) => t.id === selected) ?? null;
  const G = (g: Group, label: string, n: number, extra?: React.ReactNode) => {
    const on = JSON.stringify(g) === JSON.stringify(group);
    return (
      <button type="button" className={`gb ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setGroup(g)}>
        <span>{label}{extra}</span><span className="n">{n}</span>
      </button>
    );
  };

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
          <aside className="lv-side" aria-label="Group by">
            <div className="lv-gt">Stage</div>
            {G({ kind: 'stage', v: 'all' }, 'All Open Bids', bids.length)}
            {COLUMNS.map((c) => <span key={c.step}>{G({ kind: 'stage', v: c.step }, c.title, bids.filter((t) => t.currentStep === c.step).length)}</span>)}
            <Link className="gb" href="/evaluation"><span>Evaluation →</span><span className="n">{inEvaluation}</span></Link>
            {owners.length > 0 && <div className="lv-gt">People</div>}
            {owners.map(([id, o]) => <span key={id}>{G({ kind: 'owner', v: id }, o.name, o.n)}</span>)}
            <div className="lv-gt">Closing</div>
            {G({ kind: 'closing', v: '7' }, 'In 7 Days', bids.filter((t) => closing(t, '7')).length)}
            {G({ kind: 'closing', v: '30' }, '8–30 Days', bids.filter((t) => closing(t, '30')).length)}
            {G({ kind: 'closing', v: 'overdue' }, 'Overdue', bids.filter((t) => closing(t, 'overdue')).length)}
          </aside>

          <div className="card lv-main">
            <div className="lv-filters">
              <input aria-label="Bid No" placeholder="Bid No" value={f.bidNo} onChange={(e) => setF({ ...f, bidNo: e.target.value })} />
              <input aria-label="Customer" placeholder="Customer" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} />
              <select aria-label="Stage" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>
                <option value="">Stage</option>
                {COLUMNS.map((c) => <option key={c.step} value={c.step}>{c.title}</option>)}
              </select>
              <select aria-label="Owner" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}>
                <option value="">Owner</option>
                <option value="me">Mine</option>
                {owners.map(([id, o]) => <option key={id} value={id}>{o.name}</option>)}
              </select>
              <span className="grow" />
              <button type="button" className="btn" disabled={!filterCount} onClick={() => { setF({ bidNo: '', customer: '', stage: '', owner: '' }); setGroup({ kind: 'stage', v: 'all' }); }}>
                Filter {filterCount > 0 && <span className="cnt">{filterCount}</span>}
              </button>
              <button type="button" className="btn" aria-label={asc ? 'Sorted soonest first' : 'Sorted latest first'} onClick={() => setAsc(!asc)}>
                {asc ? <IconArrowUp size={14} /> : <IconArrowDown size={14} />} Bid Closes
              </button>
            </div>
            {inEvaluation > 0 && <div className="lv-note">Applied bids move to <Link href="/evaluation">Evaluation</Link></div>}
            {checked.length > 0 && can('act_bulk.view') && <BulkOwner ids={checked} onDone={() => { setChecked([]); reload(); }} />}

            {data && !shown.length ? (
              <div className="empty"><h3>No bids here</h3><div>{bids.length ? 'Change the filters to see more.' : 'Upload a bid PDF and its tech spec to start.'}</div></div>
            ) : (
              <table className="lv-table">
                <thead>
                  <tr>
                    <th style={{ width: 32 }}><input type="checkbox" aria-label="Select all" checked={!!page.length && page.every((t) => checked.includes(t.id))}
                      onChange={(e) => setChecked(e.target.checked ? page.map((t) => t.id) : [])} /></th>
                    <th>Customer</th><th>Item</th><th className="num">Qty</th><th>Stage</th><th>Bid No</th>
                    <th>Bid Closes {asc ? '↑' : '↓'}</th><th className="num">Left</th><th>Who</th><th className="num">Updated</th>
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
                      <td className="num">{t.quantity ?? '—'}</td>
                      <td><span className={`st ${STAGE[t.currentStep]?.[1] ?? ''}`}>{STAGE[t.currentStep]?.[0]}</span></td>
                      <td className="mono">{t.bidNo}</td>
                      <td>{fmtShort(t.bidEndDate)}</td>
                      <td className={`num left ${t.urgency}`}>{t.daysLeft == null ? '—' : t.daysLeft < 0 ? 'Closed' : `${t.daysLeft} d`}</td>
                      <td>{t.owner && <span className="av sm" title={`Owner: ${t.owner.name}`}>{initials(t.owner.name)}</span>}</td>
                      <td className="num muted">{ago(t.updatedAt ?? t.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="lv-foot">
              <div className="seg" role="group" aria-label="Rows per page">
                {[20, 100, 500, 2500].map((n) => <button key={n} type="button" aria-pressed={pageSize === n} onClick={() => setPageSize(n)}>{n}</button>)}
              </div>
              <span className="muted">{page.length} of {shown.length}</span>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="kb" style={{ gridAutoColumns: 'minmax(240px, 1fr)' }}>
            {COLUMNS.filter((c) => c.step !== 1 || shown.some((t) => t.currentStep === 1)).map((c) => {
              const cards = shown.filter((t) => t.currentStep === c.step);
              return (
                <div key={c.step} className="col">
                  <h3>{c.title}<span className="count">{cards.length}</span></h3>
                  <div className="col-sub">{c.sub}</div>
                  {cards.map((t) => <BidCard key={t.id} t={t} on={selected === t.id} onClick={() => setSelected(selected === t.id ? null : t.id)} />)}
                  {!cards.length && <div className="hint" style={{ padding: 8 }}>Nothing here</div>}
                </div>
              );
            })}
          </div>
          {sel && <BidPanel t={sel} canNoBid={can('bid_upload.edit') && can('act_cancel.view')} onNoBid={() => setNoBid(sel)} />}
        </>
      )}

      {importing && <ImportBids onClose={() => setImporting(false)} onDone={reload} />}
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
  if (t.reverseAuction) tags.push(['RA', 'ltag']);
  if (!tags.length) return null;
  return <span className="tgs">{tags.map(([l, c]) => <span key={l} className={c}>{l}</span>)}</span>;
}

function BidCard({ t, on, onClick }: { t: TenderRow; on: boolean; onClick: () => void }) {
  const tags: [string, string][] = [];
  if (t.atRisk) tags.push(['At risk', 'tag bad-solid']);
  if (t.onHold) tags.push(['On hold', 'tag warn']);
  if (t.currentStep === 2 && !t.onHold) tags.push([`Waiting ${waited(t.atStepSince).toLowerCase()}`, 'tag bad']);
  if (t.currentStep >= 3) tags.push(['Tech: Yes', 'tag good']);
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

/** The panel under the board: progress, next action and what's blocking it. */
function BidPanel({ t, canNoBid, onNoBid }: { t: TenderRow; canNoBid: boolean; onNoBid: () => void }) {
  const steps = [
    [1, 'Uploaded by Sales'], [2, 'Tech: can we do it?'], [3, 'Tech: cost price'], [4, 'Sales: apply with documents and quoted price'],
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
 * Bulk change owner (brief v2, Part D): when someone leaves, select their bids and give them a new
 * owner in one step; Admin can switch the person off at the same time.
 */
function BulkOwner({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const { can } = useAuth();
  const people = useEmployees().filter((p) => p.isActive !== false);
  const [ownerId, setOwnerId] = useState('');
  const [off, setOff] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function apply() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ changed: number; skipped: number; deactivated: string | null }>('/tenders/bulk-owner', { body: { ids, ownerId, deactivateUserId: off || undefined } });
      announceSaved(`${r.changed} bid(s) moved${r.deactivated ? `; ${r.deactivated} switched off` : ''}`);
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
      <button type="button" className="btn pri sm" disabled={busy || !ownerId} onClick={apply}>{busy ? 'Moving…' : 'Change owner'}</button>
      {error && <span style={{ color: 'var(--bad)' }}>{error}</span>}
    </div>
  );
}

