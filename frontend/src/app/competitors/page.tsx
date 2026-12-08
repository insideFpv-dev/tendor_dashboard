'use client';

import { IconPencil, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ListHead, ListView } from '@/components/ListView';
import { Dialog, Field, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtShort, STATE_LABEL, type TenderState } from '@/lib/types';

type CType = 'OEM' | 'TRADER' | 'UNKNOWN';
interface CompetitorRow {
  id: string; name: string; aliases: string[]; type: CType; class1: boolean | null;
  met: number; qualified: number; l1: number; avgGapPct: number | null; beatUs: number; weBeat: number;
  lastSeen: { id: string; bidNo: string; date: string | null } | null;
}
interface Side { qualified: boolean | null; finalPrice: number | null; rank: number | null }
interface CompetitorDetail extends Omit<CompetitorRow, 'lastSeen'> {
  history: { tender: { id: string; bidNo: string; itemCategory: string | null; customerName: string | null; bidEndDate: string | null; state: TenderState }; them: Side; us: Side | null }[];
}
const TYPE_LABEL: Record<CType, string> = { OEM: 'OEM', TRADER: 'Trader', UNKNOWN: 'Type not known' };

export default function CompetitorsPage() {
  return <Suspense><Competitors /></Suspense>;
}

function Competitors() {
  const { can } = useAuth();
  const params = useSearchParams();
  const { data, error, reload } = useLoad<CompetitorRow[]>('/competitors');
  const [selected, setSelected] = useState<string | null>(params.get('id'));
  const [adding, setAdding] = useState(false);
  const prices = can('final_prices.view');

  return (
    <>
      <ListHead title="Competitors" sub="Picked from on every TEC and final price">
        {can('competitors.edit') && <button type="button" className="btn pri" onClick={() => setAdding(true)}><IconPlus className="i" stroke={2} /> Add Competitor</button>}
      </ListHead>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <ListView<CompetitorRow>
        rows={data}
        rowKey={(c) => c.id}
        onRow={(c) => setSelected(selected === c.id ? null : c.id)}
        selectedKey={selected}
        cards={[
          { key: 'oem', label: 'OEM', match: (c) => c.type === 'OEM', note: 'Make their own drones' },
          { key: 'trader', label: 'Trader', match: (c) => c.type === 'TRADER', note: 'Resell others’ drones' },
          { key: 'l1', label: 'Were L1 Against Us', match: (c) => c.l1 > 0, tone: 'warn', note: 'Beat us on price' },
        ]}
        filters={[
          { key: 'name', label: 'Competitor', kind: 'text', value: (c) => [c.name, ...c.aliases] },
          { key: 'type', label: 'Type', kind: 'select', options: (Object.keys(TYPE_LABEL) as CType[]).map((t) => ({ value: t, label: TYPE_LABEL[t] })), match: (c, v) => c.type === v },
        ]}
        sort={{ label: 'Bids met', value: (c) => c.met, desc: true }}
        columns={[
          { key: 'name', label: 'Competitor', title: true, render: (c) => c.name },
          { key: 'alias', label: 'Also Typed as', render: (c) => (c.aliases.length ? c.aliases.join(', ') : '—') },
          { key: 'type', label: 'Type', render: (c) => <span className="st st-grey">{[TYPE_LABEL[c.type], c.class1 ? 'Class-1' : ''].filter(Boolean).join(' · ')}</span> },
          { key: 'met', label: 'Bids Met', num: true, render: (c) => c.met },
          { key: 'q', label: 'Qualified', num: true, render: (c) => c.qualified },
          { key: 'l1', label: 'Were L1', num: true, render: (c) => c.l1 },
          ...(prices ? [{ key: 'gap', label: 'Gap to Us', num: true, render: (c: CompetitorRow) => (c.avgGapPct == null ? '—'
            : <span style={{ color: c.avgGapPct < 0 ? '#B42318' : '#145C38' }}>{c.avgGapPct > 0 ? '+' : ''}{c.avgGapPct}%</span>) }] : []),
          { key: 'last', label: 'Last Seen', render: (c) => (c.lastSeen ? <span className="mono">{c.lastSeen.bidNo}</span> : '—') },
        ]}
        note={prices ? 'Gap to us: their average final price against ours on the same bid. Negative means they priced below us.' : undefined}
        empty={<><h3>No competitors yet</h3><div>They are added on a bid’s Pre-bid & TEC tab, or here.</div></>}
        onClosePanel={() => setSelected(null)}
        backLabel="Competitors"
        panel={selected && <Panel key={selected} id={selected} all={data ?? []} canEdit={can('competitors.edit')} canView={can('competitors.view')}
          onChanged={reload} onGone={() => { setSelected(null); reload(); }} />}
      />

      {adding && <CompetitorDialog onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setSelected(id); reload(); }} />}
    </>
  );
}

function Panel({ id, all, canEdit, canView, onChanged, onGone }: { id: string; all: CompetitorRow[]; canEdit: boolean; canView: boolean; onChanged: () => void; onGone: () => void }) {
  const { data: c, error, reload } = useLoad<CompetitorDetail>(canView ? `/competitors/${id}` : null);
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  if (!canView) return null;
  if (error) return <div className="card"><div className="alert bad">{error}</div></div>;
  if (!c) return <div className="card"><span className="spin" /></div>;
  return (
    <div className="card">
      <h2 style={{ marginBottom: 2 }}>{c.name} · head to head</h2>
      <p className="hint" style={{ marginTop: 0 }}>{TYPE_LABEL[c.type]}{c.class1 ? ' · Class-1 local supplier' : ''} · we beat them {c.weBeat}, they beat us {c.beatUs}</p>
      <ul className="list">
        {!c.history.length && <li className="muted">No bids yet</li>}
        {c.history.map((h) => (
          <li key={h.tender.id}>
            <div className="grow">
              <Link href={`/tenders/${h.tender.id}`}><b>{h.tender.customerName ?? h.tender.itemCategory ?? h.tender.bidNo}</b></Link>
              <span><span className="mono">{h.tender.bidNo}</span> · {fmtShort(h.tender.bidEndDate, false)}</span>
            </div>
            <div style={{ textAlign: 'right' }}>{verdict(h)}</div>
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="row" style={{ marginTop: 12 }}>
          <button type="button" className="btn sm" onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> Edit name and aliases</button>
          <button type="button" className="btn ghost sm" onClick={() => setMerging(true)}>Same company as…</button>
        </div>
      )}
      {editing && <CompetitorDialog competitor={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); onChanged(); }} />}
      {merging && <MergeDialog from={c} all={all.filter((x) => x.id !== c.id)} onClose={() => setMerging(false)} onDone={onGone} />}
    </div>
  );
}

function verdict(h: CompetitorDetail['history'][number]) {
  const gap = h.them.finalPrice != null && h.us?.finalPrice ? ((h.them.finalPrice - h.us.finalPrice) / h.us.finalPrice) * 100 : null;
  const g = gap == null ? '' : `${gap > 0 ? '+' : ''}${gap.toFixed(1)}%`;
  if (h.us?.qualified === false) return <><b className="muted">We were not qualified</b></>;
  if (h.them.qualified === false) return <><b className="muted">Disqualified at TEC</b></>;
  if (h.them.rank === 1 && h.us?.rank) return <><b className="down">They were L1</b><span className="sub-line">We were L{h.us.rank}{g ? `, they were ${g}` : ''}</span></>;
  if (h.us?.rank === 1 && h.them.rank) return <><b className="up">We were L1</b><span className="sub-line">They were L{h.them.rank}{g ? `, ${g}` : ''}</span></>;
  if (h.them.rank && h.us?.rank) return <><b>L{h.them.rank} vs our L{h.us.rank}</b><span className="sub-line">{g}</span></>;
  return <span className="muted">{h.tender.state === 'OPEN' ? 'In progress' : STATE_LABEL[h.tender.state]}</span>;
}

function CompetitorDialog({ competitor, onClose, onSaved }: { competitor?: { id: string; name: string; aliases: string[]; type: CType; class1: boolean | null }; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState(competitor?.name ?? '');
  const [aliases, setAliases] = useState((competitor?.aliases ?? []).join(', '));
  const [type, setType] = useState<CType>(competitor?.type ?? 'UNKNOWN');
  const [class1, setClass1] = useState<'' | 'yes' | 'no'>(competitor?.class1 == null ? '' : competitor.class1 ? 'yes' : 'no');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    const body = {
      name: name.trim(), aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean), type,
      ...(class1 ? { class1: class1 === 'yes' } : {}),
    };
    try {
      const res = await api<{ id: string }>(competitor ? `/competitors/${competitor.id}` : '/competitors', { method: competitor ? 'PATCH' : 'POST', body });
      onSaved(res.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={competitor ? 'Edit competitor' : 'Add competitor'} onClose={onClose}>
      <div className="form">
        <Field label="Name" required full value={name} onChange={setName} maxLength={120} />
        <Field label="Also typed as" full value={aliases} onChange={setAliases} hint="Other spellings, separated by commas. They find this company when competitors are added to a bid." />
        <div className="field">
          <label htmlFor="ctype">Type</label>
          <select id="ctype" value={type} onChange={(e) => setType(e.target.value as CType)}>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="c1">Class-1 local supplier</label>
          <select id="c1" value={class1} onChange={(e) => setClass1(e.target.value as '' | 'yes' | 'no')}>
            <option value="">Not known</option><option value="yes">Yes</option><option value="no">No</option>
          </select>
        </div>
      </div>
      {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || name.trim().length < 2} onClick={save}>{busy && <span className="spin" />} Save</button>
      </div>
    </Dialog>
  );
}

function MergeDialog({ from, all, onClose, onDone }: { from: { id: string; name: string }; all: CompetitorRow[]; onClose: () => void; onDone: () => void }) {
  const [into, setInto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function merge() {
    setBusy(true);
    setError('');
    try {
      await api(`/competitors/${from.id}/merge`, { body: { intoId: into } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={`${from.name} is the same company as…`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>Its bids move to the company you choose, and “{from.name}” is kept there as another spelling.</p>
      <div className="field">
        <label htmlFor="into" className="req">Company</label>
        <select id="into" value={into} onChange={(e) => setInto(e.target.value)}>
          <option value="">Choose…</option>
          {all.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || !into} onClick={merge}>{busy && <span className="spin" />} Merge</button>
      </div>
    </Dialog>
  );
}

