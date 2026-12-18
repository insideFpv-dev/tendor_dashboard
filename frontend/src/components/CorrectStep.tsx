'use client';

import { IconPencil } from '@tabler/icons-react';
import { Fragment, useState } from 'react';
import { DateTime24, Dialog } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, fromIstInput, toIstInput } from '@/lib/ist';
import { amountError, nameError, phoneError, placeError, rangeError } from '@/lib/rules';
import { inr, type Tender } from '@/lib/types';
import { okToDiscard, useUnsavedPrompt } from '@/lib/unsaved';

type Kind = 'text' | 'number' | 'money' | 'date' | 'datetime-local' | 'tel' | 'name' | 'place';
interface FieldDef { key: string; label: string; kind: Kind }

/** What Admin can correct on each finished step (same list as backend/src/tenders/corrections.ts). */
const FIELDS: Record<number, FieldDef[]> = {
  1: [
    // Same order as the upload check form: most important first, in pairs
    { key: 'bidNo', label: 'Bid No', kind: 'text' }, { key: 'bidEndDate', label: 'Bid Submission Deadline', kind: 'datetime-local' },
    { key: 'itemCategory', label: 'Item Category', kind: 'text' }, { key: 'quantity', label: 'Quantity', kind: 'number' },
    { key: 'prebidDateTime', label: 'Pre-Bid Date and Time', kind: 'datetime-local' }, { key: 'prebidVenue', label: 'Pre-Bid Venue', kind: 'place' },
    { key: 'customerName', label: 'Customer Name', kind: 'text' }, { key: 'customerAddress', label: 'Customer Address', kind: 'text' },
    { key: 'emdAmount', label: 'EMD Amount (₹)', kind: 'money' }, { key: 'deliveryDays', label: 'Delivery Time (Days)', kind: 'number' },
    { key: 'epbgPercent', label: 'ePBG %', kind: 'number' }, { key: 'epbgDuration', label: 'ePBG duration (months)', kind: 'number' },
    { key: 'bidOpeningAt', label: 'Bid Live Date and Time', kind: 'datetime-local' }, { key: 'bidReleaseDate', label: 'Bid Publish Date', kind: 'date' },
  ],
  3: [{ key: 'costPrice', label: 'Cost Price (₹)', kind: 'money' }],
  4: [{ key: 'quotedPrice', label: 'Quoted Price (₹)', kind: 'money' }],
  5: [
    { key: 'prebidDateTime', label: 'Pre-Bid Date and Time', kind: 'datetime-local' }, { key: 'prebidVenue', label: 'Pre-Bid Venue', kind: 'place' },
    { key: 'prebidSkipReason', label: 'Reason for Not Attending', kind: 'text' },
  ],
  6: [{ key: 'tecDateTime', label: 'TEC From', kind: 'date' }, { key: 'tecDateTo', label: 'TEC To', kind: 'date' }, { key: 'tecVenue', label: 'TEC Place', kind: 'place' }],
  8: [{ key: 'disqualifyReason', label: 'Reason We Were Not Qualified', kind: 'text' }],
};
const LABEL: Record<string, FieldDef> = { ...Object.fromEntries(Object.values(FIELDS).flat().map((f) => [f.key, f])), prebidHeld: { key: 'prebidHeld', label: 'Pre-Bid Meeting', kind: 'text' } };

export const canCorrectStep = (step: number) => !!FIELDS[step];

const currentValue = (t: Tender, key: string): unknown => (t as unknown as Record<string, unknown>)[key];

const toInput = (f: FieldDef, v: unknown) =>
  v == null ? '' : f.kind === 'date' || f.kind === 'datetime-local' ? toIstInput(String(v), f.kind) : String(v);

const check = (f: FieldDef, v: string) =>
  f.kind === 'tel' ? phoneError(v) : f.kind === 'name' ? nameError(v) : f.kind === 'place' ? placeError(v)
    : f.kind === 'money' ? amountError(v) : f.kind === 'number' ? rangeError(v, 0, 1_000_000) : '';

/** How a logged old/new value is shown. */
export function showValue(key: string, v: unknown): string {
  if (key === 'prebidHeld') return v === false ? 'No Pre-Bid' : 'Pre-Bid Held';
  if (v == null || v === '') return '—';
  const f = LABEL[key];
  if (f?.kind === 'money') return inr(v as string);
  if (f?.kind === 'date') return fmtDate(String(v));
  if (f?.kind === 'datetime-local') return fmtDateTime(String(v));
  return String(v);
}
export const fieldLabel = (key: string) => LABEL[key]?.label ?? key;

/** Admin-only: change values on a finished step, with a reason. Every change is logged. */
export function CorrectStep({ tender, step, onDone, buttonClass = 'btn sm' }: { tender: Tender; step: number; onDone: () => void; buttonClass?: string }) {
  const fields = FIELDS[step] ?? [];
  const initial = Object.fromEntries(fields.map((f) => [f.key, toInput(f, currentValue(tender, f.key))]));
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Bid details and Pre-Bid: "No pre-bid meeting" (hides the pre-bid date, venue and reason)
  const hasPrebidToggle = step === 1 || step === 5;
  const initialNoPre = tender.prebidHeld === false;
  const [noPre, setNoPre] = useState(initialNoPre);
  const toggled = hasPrebidToggle && noPre !== initialNoPre;
  const hidden = (k: string) => hasPrebidToggle && noPre && (k === 'prebidDateTime' || k === 'prebidVenue' || k === 'prebidSkipReason');

  const changed = fields.filter((f) => !hidden(f.key) && values[f.key] !== initial[f.key]);
  const count = changed.length + (toggled ? 1 : 0);
  const problems = changed.map((f) => check(f, values[f.key] ?? '')).filter(Boolean);
  useUnsavedPrompt(open && (count > 0 || !!reason.trim()));

  function close() {
    if (!okToDiscard(count > 0 || !!reason.trim())) return;
    setValues(initial);
    setNoPre(initialNoPre);
    setReason('');
    setError('');
    setOpen(false);
  }

  async function save() {
    setBusy(true);
    setError('');
    const changes: Record<string, unknown> = Object.fromEntries(changed.map((f) => {
      const v = values[f.key] ?? '';
      return [f.key, f.kind === 'date' || f.kind === 'datetime-local' ? fromIstInput(v) : f.kind === 'money' || f.kind === 'number' ? Number(v) : v.trim()];
    }));
    if (toggled) changes.noPrebid = noPre;
    try {
      await api(`/tenders/${tender.id}/correct`, { method: 'PATCH', body: { step, changes, reason } });
      setOpen(false);
      setReason('');
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const button = (
    <button type="button" className={buttonClass} onClick={() => setOpen(true)}>
      <IconPencil className="i" stroke={1.8} /> Edit
    </button>
  );
  if (!open) return button;
  // Changing saved information opens as a pop-up over the step, not inline
  return (
    <>
    {button}
    <Dialog title="Edit this step" onClose={close} wide>
    <div className="correct-pop">
      <p className="hint" style={{ margin: '-4px 0 14px' }}>Admin only. The old and new values and your reason are kept in the log.</p>
      <div className="form">
        {fields.map((f) => {
          const toggle = hasPrebidToggle && f.key === 'prebidDateTime' ? (
            <div key="no-prebid" className="field full">
              <label className={`pb-toggle${noPre ? ' on' : ''}`}>
                <input type="checkbox" checked={noPre} onChange={(e) => setNoPre(e.target.checked)} />
                <span><b>No Pre-Bid Meeting for This Bid</b><small>{noPre ? 'Pre-bid is recorded as not held; no date or venue needed.' : 'Tick if the bid has no pre-bid; otherwise enter its date and venue.'}</small></span>
              </label>
            </div>
          ) : null;
          if (hidden(f.key)) return toggle;
          const err = values[f.key] !== initial[f.key] ? check(f, values[f.key] ?? '') : '';
          const type = f.kind === 'money' || f.kind === 'number' ? 'number' : f.kind === 'date' || f.kind === 'datetime-local' ? f.kind : f.kind === 'tel' ? 'tel' : 'text';
          return (
            <Fragment key={f.key}>{toggle}<div className={`field ${err ? 'bad' : ''}`}>
              <label htmlFor={`c-${f.key}`}>{f.label}</label>
              {type === 'datetime-local' ? (
                <DateTime24 id={`c-${f.key}`} value={values[f.key] ?? ''} invalid={!!err} onChange={(v) => setValues({ ...values, [f.key]: v })} />
              ) : (
                <input id={`c-${f.key}`} type={type} value={values[f.key] ?? ''} aria-invalid={err ? true : undefined}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
              )}
              {err && <span className="err">{err}</span>}
            </div></Fragment>
          );
        })}
        <div className="field full">
          <label className="req" htmlFor="c-reason">Reason for the Correction</label>
          <textarea id="c-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Buyer issued a corrigendum moving the TEC" />
        </div>
      </div>
      {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>Error: {error}</div>}
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
        <button type="button" className="btn" onClick={close}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || !count || !!problems.length || !reason.trim()} onClick={save}>
          {busy && <span className="spin" />} Save correction{count > 1 ? `s (${count})` : ''}
        </button>
      </div>
    </div>
    </Dialog>
    </>
  );
}
