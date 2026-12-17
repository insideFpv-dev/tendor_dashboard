'use client';

import { IconPencil, IconRefresh } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { SpecKey, Specs, SpecsStatus, SpecValue, Tender } from '@/lib/types';
import { announceSaved, Dialog, Footer } from './ui';

/** Same order and units as backend documents/spec-parser.ts SPEC_FIELDS. */
export const SPEC_FIELDS: { key: SpecKey; label: string; unit: string; text?: boolean }[] = [
  { key: 'rangeKm', label: 'Range', unit: 'km' },
  { key: 'flightTimeMin', label: 'Flight time', unit: 'min' },
  { key: 'payloadKg', label: 'Payload', unit: 'kg' },
  { key: 'weightKg', label: 'Weight / MTOW', unit: 'kg' },
  { key: 'maxSpeedKmph', label: 'Max speed', unit: 'km/h' },
  { key: 'altitudeM', label: 'Operating altitude', unit: 'm' },
  { key: 'windKmph', label: 'Wind resistance', unit: 'km/h' },
  { key: 'tempMinC', label: 'Min temperature', unit: '°C' },
  { key: 'tempMaxC', label: 'Max temperature', unit: '°C' },
  { key: 'warrantyYears', label: 'Warranty', unit: 'years' },
  { key: 'ipRating', label: 'IP rating', unit: '', text: true },
];

export const specText = (v: SpecValue | undefined, unit: string) =>
  v == null ? '—' : `${v.bound ? `${v.bound} ` : ''}${v.value}${unit ? ` ${unit}` : ''}`;

const STATUS: Record<SpecsStatus, [string, string]> = {
  READING: ['st-blue', 'Reading tech spec…'],
  DONE: ['st-orange', 'Read from tech spec · check'],
  NONE: ['st-orange', 'Nothing found'],
  FAILED: ['st-red', 'Could not read'],
};

type Row = { bound: '' | '≥' | '≤'; value: string };

/**
 * The standard specs (range, flight time, payload…) read from the tech specification when Sales
 * uploads it. Reading a scanned spec takes a minute or so, so this card checks back until it's done.
 * Sales or Tech correct the values; a value Sales typed in isn't replaced by a later reading.
 */
export function SpecsCard({ t, reload }: { t: Pick<Tender, 'id' | 'specs' | 'specsStatus'>; reload?: () => void }) {
  const { can } = useAuth();
  const canEdit = can('bid_upload.edit') || can('tech_review.edit');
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

  // Range, flight time and payload always show (— until found or entered); the rest only when found
  const CORE: SpecKey[] = ['rangeKm', 'flightTimeMin', 'payloadKg'];
  const found = SPEC_FIELDS.filter(({ key }) => specs[key] != null);
  const shown = SPEC_FIELDS.filter(({ key }) => CORE.includes(key) || specs[key] != null);
  const [cls, label] = status ? STATUS[status] : ['', ''];
  const badge = specs.edited && status !== 'READING' ? <span className="st st-purple">Checked by team</span> : status ? <span className={`st ${cls}`}>{label}</span> : null;

  return (
    <div className={`subcard sp-card hl-sec${status === 'READING' ? '' : !found.length || status === 'FAILED' || (!specs.edited && status === 'DONE') ? ' warn' : ' ok'}`}>
      <div className="sp-head">
        <h3 className="sub">Standard Specs</h3>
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
          <div className="sp-edit">
            {SPEC_FIELDS.map(({ key, label: l, unit, text }) => (
              <label key={key} className="sp-erow">
                <span className="sp-l">{l}</span>
                {!text ? (
                  <select className="cin sp-b" aria-label={`${l}: limit`} value={rows[key]?.bound ?? ''} onChange={(e) => setRows({ ...rows, [key]: { ...rows[key], bound: e.target.value as Row['bound'] } })}>
                    <option value="">=</option><option value="≥">≥ min</option><option value="≤">≤ max</option>
                  </select>
                ) : <span />}
                <input className="cin" aria-label={l} inputMode={text ? 'text' : 'decimal'} value={rows[key]?.value ?? ''} placeholder={text ? 'e.g. IP54' : ''}
                  onChange={(e) => setRows({ ...rows, [key]: { ...rows[key], value: e.target.value } })} />
                <span className="sp-u">{unit}</span>
              </label>
            ))}
          </div>
          <Footer error={error} busy={busy} label="Save specs" onClick={save} note="Leave a value empty if the spec doesn't give it">
            <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
          </Footer>
        </Dialog>
      )}
      {status === 'READING' && !found.length ? (
        <p className="hint sp-wait"><span className="spin" /> Reading the tech specification. Scanned pages take a minute or two.</p>
      ) : (
        <>
          <dl className="sp-grid">
            {shown.map(({ key, label: l, unit }) => (
              <div key={key} className={`sp-item${specs[key] == null ? ' empty' : ''}`} title={specs[key]?.line ? `From the tech spec: ${specs[key]!.line}` : undefined}>
                <dt>{l}</dt>
                <dd>{specText(specs[key], unit)}</dd>
              </div>
            ))}
          </dl>
          {!found.length && <p className="hint sp-note">{status === 'FAILED' ? 'The tech specification could not be read.' : status ? 'No standard specs were found in the tech specification.' : 'Not read yet.'}{canEdit ? ' Use Edit to enter them.' : ''}</p>}
          {found.length > 0 && !specs.edited && status === 'DONE' && <p className="hint sp-note">Read by OCR: check against the PDF before relying on it. Hover a value to see the line it came from.</p>}
        </>
      )}
      {!editing && error && <div className="alert bad" role="alert" style={{ marginTop: 10 }}>{error}</div>}
    </div>
  );
}
