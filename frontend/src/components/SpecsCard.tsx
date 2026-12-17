'use client';

import { IconPencil, IconRefresh } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { SpecKey, Specs, SpecsStatus, SpecValue, Tender } from '@/lib/types';
import { announceSaved, Dialog, Footer } from './ui';

/** Same keys and units as backend documents/spec-parser.ts SPEC_FIELDS. All are required. */
export const SPEC_FIELDS: { key: SpecKey; label: string; unit: string }[] = [
  { key: 'rangeKm', label: 'Range', unit: 'km' },
  { key: 'flightTimeMin', label: 'Flight time', unit: 'min' },
  { key: 'payloadKg', label: 'Payload', unit: 'kg' },
  { key: 'weightKg', label: 'Weight / MTOW', unit: 'kg' },
  { key: 'altitudeM', label: 'Operating altitude', unit: 'm' },
  { key: 'tempMinC', label: 'Min temperature', unit: '°C' },
  { key: 'tempMaxC', label: 'Max temperature', unit: '°C' },
];
/** Shown as one row/tile: the operating temperature range. */
const SINGLE = SPEC_FIELDS.filter((f) => f.key !== 'tempMinC' && f.key !== 'tempMaxC');

/** Labels of the required specs still empty (same as the backend's specsMissing). */
export function specsMissing(specs: Specs | null | undefined): string[] {
  const empty = (k: SpecKey) => specs?.[k]?.value == null || specs?.[k]?.value === '';
  const out = SINGLE.filter(({ key }) => empty(key)).map((f) => f.label);
  if (empty('tempMinC') || empty('tempMaxC')) out.push('Operating temperature');
  return out;
}

const tempText = (s: Specs) => (s.tempMinC == null && s.tempMaxC == null ? '—'
  : `${s.tempMinC?.value ?? '?'} to ${s.tempMaxC?.value ?? '?'} °C`);

export const specText = (v: SpecValue | undefined, unit: string) =>
  v == null ? '—' : `${v.bound ? `${v.bound} ` : ''}${v.value}${unit ? ` ${unit}` : ''}`;

const STATUS: Record<SpecsStatus, [string, string]> = {
  READING: ['st-blue', 'Reading Tech Spec…'],
  DONE: ['st-orange', 'Read from Tech Spec · Check'],
  NONE: ['st-orange', 'Nothing Found'],
  FAILED: ['st-red', 'Could Not Read'],
};

type Row = { bound: '' | '≥' | '≤'; value: string };

/**
 * The standard specs (range, flight time, payload…) read from the tech specification when Sales
 * uploads it. Reading a scanned spec takes a minute or so, so this card checks back until it's done.
 * Sales or Tech correct the values; a value Sales typed in isn't replaced by a later reading.
 */
export function SpecsCard({ t, reload }: { t: Pick<Tender, 'id' | 'specs' | 'specsStatus'> & { state?: Tender['state'] }; reload?: () => void }) {
  const { can } = useAuth();
  const closed = t.state === 'NO_BID' || t.state === 'CANCELLED'; // reopen the tender to change anything
  const canEdit = !closed && (can('bid_upload.edit') || can('tech_review.edit'));
  const [specs, setSpecs] = useState<Specs>(t.specs ?? {});
  const [status, setStatus] = useState<SpecsStatus | null>(t.specsStatus ?? null);
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setSpecs(t.specs ?? {}); setStatus(t.specsStatus ?? null); }, [t.specs, t.specsStatus]);

  // While the spec is being read, check every 5 s
  useEffect(() => {
    if (status !== 'READING') return;
    const timer = setInterval(async () => {
      try {
        const x = await api<Pick<Tender, 'specs' | 'specsStatus'>>(`/tenders/${t.id}`);
        if (x.specsStatus !== 'READING') {
          setSpecs(x.specs ?? {});
          setStatus(x.specsStatus ?? null);
          reload?.();
        }
      } catch { /* try again next tick */ }
    }, 5000);
    return () => clearInterval(timer);
  }, [status, t.id, reload]);

  function startEdit() {
    setRows(Object.fromEntries(SPEC_FIELDS.map(({ key }) => [key, { bound: specs[key]?.bound ?? '', value: specs[key] ? String(specs[key]!.value) : '' }])));
    setError('');
    setEditing(true);
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(SPEC_FIELDS.map(({ key }) => [key, rows[key]?.value.trim() ? { value: rows[key].value.trim(), bound: rows[key].bound || undefined } : null]));
      const r = await api<{ specs: Specs; specsStatus: SpecsStatus }>(`/tenders/${t.id}/specs`, { method: 'PUT', body });
      setSpecs(r.specs);
      setStatus(r.specsStatus);
      setEditing(false);
      announceSaved('Specs saved');
      reload?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reread() {
    setError('');
    try {
      await api(`/tenders/${t.id}/specs/read`, { method: 'POST' });
      setStatus('READING');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // All required: every spec shows (— until found or entered), temperature as one range
  const found = SPEC_FIELDS.filter(({ key }) => specs[key] != null);
  const missing = specsMissing(specs);
  const rowMissing = SPEC_FIELDS.filter(({ key }) => !rows[key]?.value?.trim()).length > 0;
  const [cls, label] = status ? STATUS[status] : ['', ''];
  const badge = specs.edited && status !== 'READING' ? <span className="st st-purple">Checked by Team</span> : status ? <span className={`st ${cls}`}>{label}</span> : null;

  return (
    <div className={`subcard sp-card hl-sec${status === 'READING' ? '' : missing.length || status === 'FAILED' || (!specs.edited && status === 'DONE') ? ' warn' : ' ok'}`}>
      <div className="sp-head">
        <h3 className="sub">Standard Specs <span className="req-star">*</span></h3>
        {badge}
        <span className="sp-grow" />
        {canEdit && status !== 'READING' && (
          <>
            {!specs.edited && <button type="button" className="btn ghost sm" onClick={reread} title="Read the tech specification again"><IconRefresh className="i" stroke={1.8} /> Read again</button>}
            <button type="button" className="btn sm" onClick={startEdit}><IconPencil className="i" stroke={1.8} /> Edit</button>
          </>
        )}
      </div>

      {editing && (
        <Dialog title="Edit standard specs" wide onClose={() => setEditing(false)}>
          <p className="hint" style={{ margin: '-4px 0 12px' }}>From the tech specification (data sheet). Save what you have; all are required before the bid goes to Tech.</p>
          <div className="sp-edit">
            {SINGLE.map(({ key, label: l, unit }) => (
              <label key={key} className="sp-erow">
                <span className="sp-l">{l} <span className="req-star">*</span></span>
                <select className="cin sp-b" aria-label={`${l}: limit`} value={rows[key]?.bound ?? ''} onChange={(e) => setRows({ ...rows, [key]: { ...rows[key], bound: e.target.value as Row['bound'] } })}>
                  <option value="">=</option><option value="≥">≥ min</option><option value="≤">≤ max</option>
                </select>
                <input className="cin" aria-label={l} inputMode="decimal" value={rows[key]?.value ?? ''}
                  onChange={(e) => setRows({ ...rows, [key]: { ...rows[key], value: e.target.value } })} />
                <span className="sp-u">{unit}</span>
              </label>
            ))}
            <div className="sp-erow sp-temp">
              <span className="sp-l">Operating temperature <span className="req-star">*</span></span>
              <input className="cin" aria-label="Min temperature" inputMode="decimal" placeholder="Min" value={rows.tempMinC?.value ?? ''}
                onChange={(e) => setRows({ ...rows, tempMinC: { ...rows.tempMinC, bound: '', value: e.target.value } })} />
              <span className="sp-to">to</span>
              <input className="cin" aria-label="Max temperature" inputMode="decimal" placeholder="Max" value={rows.tempMaxC?.value ?? ''}
                onChange={(e) => setRows({ ...rows, tempMaxC: { ...rows.tempMaxC, bound: '', value: e.target.value } })} />
              <span className="sp-u">°C</span>
            </div>
          </div>
          <Footer error={error} busy={busy} label="Save specs" onClick={save}
            note={rowMissing ? `Can be saved now. Still needed before sending to Tech: ${specsMissing(Object.fromEntries(SPEC_FIELDS.map(({ key }) => [key, rows[key]?.value?.trim() ? { value: rows[key]!.value } : undefined])) as Specs).join(', ')}.` : undefined}>
            <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
          </Footer>
        </Dialog>
      )}
      {status === 'READING' && !found.length ? (
        <p className="hint sp-wait"><span className="spin" /> Reading the tech specification. Scanned pages take a minute or two.</p>
      ) : (
        <>
          <dl className="sp-grid">
            {SINGLE.map(({ key, label: l, unit }) => (
              <div key={key} className={`sp-item${specs[key] == null ? ' empty' : ''}`} title={specs[key]?.line ? `From the tech spec: ${specs[key]!.line}` : undefined}>
                <dt>{l}</dt>
                <dd>{specText(specs[key], unit)}</dd>
              </div>
            ))}
            <div className={`sp-item${specs.tempMinC == null && specs.tempMaxC == null ? ' empty' : ''}`} title={specs.tempMinC?.line ? `From the tech spec: ${specs.tempMinC.line}` : undefined}>
              <dt title="Operating temperature">Temperature</dt>
              <dd>{tempText(specs)}</dd>
            </div>
          </dl>
          {missing.length > 0 && <p className="hint sp-note sp-missing">Missing: {missing.join(', ')}.{canEdit ? ' Use Edit to enter them from the data sheet.' : ''}</p>}
          {!found.length && status === 'FAILED' && <p className="hint sp-note">The tech specification could not be read.</p>}
          {found.length > 0 && !specs.edited && status === 'DONE' && <p className="hint sp-note">Read by OCR: check against the PDF before relying on it. Hover a value to see the line it came from.</p>}
        </>
      )}
      {!editing && error && <div className="alert bad" role="alert" style={{ marginTop: 10 }}>{error}</div>}
    </div>
  );
}
