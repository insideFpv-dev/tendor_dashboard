'use client';

import { IconCheck, IconPlus, IconSearch } from '@tabler/icons-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Kpi, ReasonDialog, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { daysLeftLabel, fmtDateTime, fmtShort, initials, inr, STEP_TITLES, waited, type TenderRow } from '@/lib/types';

const COLUMNS = [
  { step: 1, title: 'Check details', sub: 'Sales · check what was read and send to Tech' },
  { step: 2, title: 'Tech review', sub: 'Tech · can we do it?' },
  { step: 3, title: 'Cost price', sub: 'Tech · cost price and BOM' },
  { step: 4, title: 'Apply on GeM', sub: 'Sales · documents and quoted price' },
];
type Filter = 'all' | 'mine' | 'week' | 'risk' | 'ra';

/** Bids before submission (steps 1–4): board or list, sorted by closing time. */
export default function BidsPage() {
  const { user, can } = useAuth();
  const { data, error, reload } = useLoad<TenderRow[]>('/tenders?state=OPEN');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [noBid, setNoBid] = useState<TenderRow | null>(null);

  const bids = useMemo(() => (data ?? []).filter((t) => t.currentStep <= 4), [data]);
  const term = q.trim().toLowerCase();
  const shown = bids
    .filter((t) => filter !== 'mine' || t.owner?.id === user?.id)
    .filter((t) => filter !== 'week' || (t.daysLeft != null && t.daysLeft <= 7))
    .filter((t) => filter !== 'risk' || t.atRisk)
    .filter((t) => filter !== 'ra' || t.reverseAuction)
    .filter((t) => !term || [t.bidNo, t.customerName, t.itemCategory].some((v) => v?.toLowerCase().includes(term)))
    .sort((a, b) => (a.bidEndDate ?? '9').localeCompare(b.bidEndDate ?? '9'));
  const columns = COLUMNS.filter((c) => c.step !== 1 || shown.some((t) => t.currentStep === 1));
  const sel = bids.find((t) => t.id === selected) ?? null;
  const emd = bids.reduce((s, t) => s + Number(t.emdAmount ?? 0), 0);

  return (
    <>
      <div className="ph">
        <div>
          <h1>Bids</h1>
          <p>Before submission, sorted by closing time. Applied bids move to Evaluation; a No from Tech closes the bid as no-bid.</p>
        </div>
        <div className="row">
          <div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
          </div>
          {can('bid_upload.edit') && <Link className="btn pri" href="/tenders/new"><IconPlus className="i" stroke={2} /> Upload a bid</Link>}
        </div>
      </div>

      {error && <div className="alert bad" role="alert">{error}</div>}

      <div className="g g4">
        <Kpi label="Open bids" value={data ? bids.length : '…'} />
        <Kpi label="Closing in 7 days" value={bids.filter((t) => t.daysLeft != null && t.daysLeft <= 7).length} />
        <Kpi label="At risk" value={bids.filter((t) => t.atRisk).length} note="Closing soon and not yet applied" tone={bids.some((t) => t.atRisk) ? 'bad' : undefined} />
        {can('bid_upload.view') && <Kpi label="EMD to arrange" value={inr(emd)} note="Across open bids" />}
      </div>

      <div className="toolbar" style={{ margin: 0 }}>
        <label className="inp">
          <IconSearch className="i" stroke={1.8} />
          <span className="sr">Search</span>
          <input type="search" placeholder="Bid no, customer, item" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="chips" role="group" aria-label="Filter">
          {([['all', 'All'], ['mine', 'Mine'], ['week', 'Closing in 7 days'], ['risk', 'At risk'], ['ra', 'Reverse auction']] as [Filter, string][]).map(([k, l]) => (
            <button key={k} type="button" className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      </div>

      {data && !bids.length ? (
        <div className="card empty">
          <h3>No open bids</h3>
          <div>Upload a bid PDF and its tech spec to start.</div>
          {can('bid_upload.edit') && <Link className="btn pri" href="/tenders/new"><IconPlus className="i" stroke={2} /> Upload a bid</Link>}
        </div>
      ) : view === 'board' ? (
        <div className="kb" style={{ gridAutoColumns: `minmax(260px, 1fr)` }}>
          {columns.map((c) => {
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
      ) : (
        <div className="card">
          <div className="tw">
            <table>
              <thead><tr><th>Bid</th><th>Customer · item</th><th>Step</th><th>Closes</th><th>Owner</th><th>Next</th></tr></thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className={selected === t.id ? 'sel' : ''} onClick={() => setSelected(t.id)} style={{ cursor: 'pointer' }}>
                    <td><Link className="t mono" href={`/tenders/${t.id}`}>{t.bidNo}</Link></td>
                    <td><b className="ink">{t.customerName ?? '—'}</b><span className="sub-line">{t.itemCategory} × {t.quantity ?? '—'}</span></td>
                    <td>{t.currentStep}. {STEP_TITLES[t.currentStep]}</td>
                    <td>{fmtShort(t.bidEndDate)}<span className={`sub-line ${t.urgency}`}>{daysLeftLabel(t.daysLeft)}</span></td>
                    <td>{t.owner?.name ?? '—'}</td>
                    <td className="wrap">{t.next.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sel && <BidPanel t={sel} canNoBid={can('bid_upload.edit')} onNoBid={() => setNoBid(sel)} />}

      {noBid && (
        <ReasonDialog title={`Mark ${noBid.bidNo} as no-bid`} intro="The bid closes and stays in the records with your reason." label="Reason" action="Mark as no-bid" danger
          onClose={() => setNoBid(null)}
          onSubmit={async (reason) => { await api(`/tenders/${noBid.id}/no-bid`, { body: { reason } }); setSelected(null); reload(); }} />
      )}
    </>
  );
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
          {canNoBid && <button type="button" className="btn" onClick={onNoBid}>Mark as no-bid</button>}
        </div>
      </div>
    </div>
  );
}
