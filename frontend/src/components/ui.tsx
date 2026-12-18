'use client';

import { IconArrowRight, IconArrowUpRight, IconCheck } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/lib/api';
import type { Employee } from '@/lib/types';
import { fmtDateTime, fromIstInput } from '@/lib/ist';

/** Active employees, for the people pickers. */
export function useEmployees() {
  const [list, setList] = useState<Employee[]>([]);
  useEffect(() => {
    api<Employee[]>('/employees').then((l) => setList(l.filter((e) => e.isActive !== false))).catch(() => {});
  }, []);
  return list;
}

/** Only people with this role, e.g. Tech staff for the Tech TEC attendees (Admin isn't listed). */
export const ofRole = (list: Employee[], role: string) => list.filter((e) => e.role.name === role);

/** Loads something from the API, with reload. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    if (!path) return;
    api<T>(path).then((d) => { setData(d); setError(''); }).catch((e) => setError((e as Error).message));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

/** Messages for the "Saved" toast after each step. */
const SAVED: Record<string, string> = {
  review: 'Decision Saved', cost: 'Cost Price Saved', apply: 'Marked as Applied on GeM', prebid: 'Pre-Bid Saved',
  'tec-sales': 'TEC Details Saved', 'tec-tech': 'Tech Attendees Saved', competitors: 'Competitors Saved',
  qualification: 'TEC Result Saved', final: 'Final Prices Saved',
};

/** Shows the "Saved" toast and closes any open "Change" form (see SavedToast and Editable). */
export function announceSaved(message: string) {
  window.dispatchEvent(new CustomEvent('step-saved', { detail: message }));
}

/** POST a step and reload, keeping the error to show. */
/** A step's form was saved: the step drawer closes itself (the activity list shows it as done). */
export function stepDone() {
  window.dispatchEvent(new CustomEvent('step-done'));
}

export function useStep(tenderId: string, onDone: () => void) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(path: string, body?: unknown) {
    setBusy(true);
    setError('');
    try {
      await api(`/tenders/${tenderId}/${path}`, { method: 'POST', body });
      announceSaved(SAVED[path] ?? 'Saved');
      stepDone();
      onDone();
    } catch (e) {
      setError((e as Error).message);
      onDone(); // reload anyway: if it did go through (a second click, a lost reply) the page moves on
    } finally {
      setBusy(false);
    }
  }
  return { submit, error, busy };
}

/**
 * A form's error, note and Save button. Inside a step drawer the Save button (and any buttons passed as
 * children) moves up into the drawer header, where it stays visible however long the form is. Only the
 * first form in a drawer does this; dialogs keep their buttons in place.
 */
export function Footer(props: { error: string; busy: boolean; disabled?: boolean; label: string; onClick: () => void; note?: React.ReactNode; children?: React.ReactNode;
  /** Light the button up (brand accent, short pulse) once everything it needs is filled in */
  highlight?: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // In a step drawer a refused save shows as a pop-up (the button is up in the header, far from the form)
  const [seen, setSeen] = useState('');
  useEffect(() => { if (!props.error || props.busy) setSeen(''); }, [props.error, props.busy]); // a new try shows it again
  useEffect(() => {
    const el = anchor.current;
    const drawer = el?.closest('[role="dialog"]');
    const target = drawer?.classList.contains('bp-drawer') ? drawer.querySelector<HTMLElement>('.bp-dh-slot') : null;
    if (!target || target.dataset.claimed) return;
    target.dataset.claimed = '1';
    setSlot(target);
    return () => { delete target.dataset.claimed; };
  }, []);
  const buttons = (
    <div className="row">
      {props.children}
      <button type="button" className={`btn pri${props.highlight && !props.disabled && !props.busy ? ' ready' : ''}`} disabled={props.busy || props.disabled} onClick={props.onClick}>
        {props.busy ? <span className="spin" /> : <IconCheck className="i" stroke={2} />} {props.label}
      </button>
    </div>
  );
  return (
    <>
      <span ref={anchor} hidden />
      {props.error && !slot && <div className="alert bad" role="alert" style={{ marginTop: 16 }}>{props.error}</div>}
      {props.error && slot && seen !== props.error && (
        <Dialog title="Can’t save this step" onClose={() => setSeen(props.error)}>
          <div className="alert bad" role="alert" style={{ margin: 0 }}>{props.error}</div>
          <div className="row end" style={{ marginTop: 16 }}><button type="button" className="btn pri" autoFocus onClick={() => setSeen(props.error)}>OK</button></div>
        </Dialog>
      )}
      {slot ? createPortal(
        // In the drawer header: the button, and under it what is still missing (amber while it can't be pressed)
        <div className="dh-foot">
          {buttons}
          {props.note && <span className={`dh-note${props.disabled ? ' warn' : ''}`} title={typeof props.note === 'string' ? props.note : undefined}>{props.note}</span>}
        </div>,
        slot,
      ) : (
        // Note on the left (wraps if long), buttons always together on the right
        <div className="form-foot">
          {props.note ? <span className={`hint${props.disabled ? ' warn' : ''}`}>{props.note}</span> : <span />}
          {buttons}
        </div>
      )}
    </>
  );
}

/** Harbor chips used as a single choice. */
/** tone colours an option: green for yes / go, red for no, amber for wait (soft tint, solid when picked). */
export function Choice<T extends string>(props: { label: string; value: T | null; options: { value: T; label: string; tone?: 'good' | 'bad' | 'warn' }[]; onChange: (v: T) => void; required?: boolean }) {
  return (
    <div className="field">
      <label className={props.required === false ? '' : 'req'}>{props.label}</label>
      <div className="chips" role="group" aria-label={props.label}>
        {props.options.map((o) => (
          <button key={o.value} type="button" className={`chip${o.tone ? ` tone-${o.tone}` : ''}`} aria-pressed={props.value === o.value} onClick={() => props.onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Field(props: {
  label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; hint?: React.ReactNode; full?: boolean;
  error?: string; inputMode?: 'numeric' | 'tel' | 'decimal' | 'text'; min?: number; max?: number; maxLength?: number; placeholder?: string;
  textarea?: boolean;
}) {
  const id = `f-${props.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div className={`field ${props.full ? 'full' : ''} ${props.error ? 'bad' : ''}`}>
      <label className={props.required ? 'req' : ''} htmlFor={id}>{props.label}</label>
      {props.textarea ? (
        <textarea id={id} rows={3} value={props.value} onChange={(e) => props.onChange(e.target.value)} placeholder={props.placeholder}
          maxLength={props.maxLength} aria-invalid={props.error ? true : undefined} />
      ) : props.type === 'datetime-local' ? (
        <DateTime24 id={id} value={props.value} onChange={props.onChange} invalid={!!props.error} describedBy={props.error ? `${id}-err` : undefined} />
      ) : (
        <input id={id} type={props.type ?? 'text'} value={props.value} onChange={(e) => props.onChange(e.target.value)}
          inputMode={props.inputMode} min={props.min} max={props.max} maxLength={props.maxLength} placeholder={props.placeholder}
          aria-invalid={props.error ? true : undefined} aria-describedby={props.error ? `${id}-err` : undefined} />
      )}
      {props.error ? <span className="err" id={`${id}-err`}>{props.error}</span> : props.hint && <span className="hint">{props.hint}</span>}
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

/**
 * Date and 24-hour time, the same on every computer and phone (the browser's own date-time box
 * follows the computer's language and can show 12-hour AM/PM). Value: "YYYY-MM-DDTHH:mm" in IST,
 * the same as a datetime-local box; empty until both the date and the hour are chosen.
 */
export function DateTime24(props: { id?: string; value: string; onChange: (v: string) => void; invalid?: boolean; describedBy?: string }) {
  const split = (v: string) => {
    const [d = '', t = ''] = v ? v.split('T') : [];
    const [h = '', m = ''] = t.split(':');
    return { d, h, m: m.slice(0, 2) };
  };
  const [parts, setParts] = useState(() => split(props.value));
  // Follow a value set from outside (a form reset or a value read from the PDF)
  useEffect(() => {
    const cur = parts.d && parts.h ? `${parts.d}T${parts.h}:${parts.m || '00'}` : '';
    if (props.value !== cur) setParts(split(props.value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.value]);
  const set = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch };
    setParts(next);
    props.onChange(next.d && next.h ? `${next.d}T${next.h}:${next.m || '00'}` : '');
  };
  const minutes = parts.m && !MINUTES.includes(parts.m) ? [...MINUTES, parts.m].sort() : MINUTES;
  const shown = props.value ? fmtDateTime(fromIstInput(props.value)) : '';
  return (
    <>
      <div className="dt24">
        <input id={props.id} type="date" value={parts.d} onChange={(e) => set({ d: e.target.value })}
          aria-invalid={props.invalid || undefined} aria-describedby={props.describedBy} />
        <select aria-label="Hour (24-hour)" value={parts.h} onChange={(e) => set({ h: e.target.value })}>
          <option value="">HH</option>
          {HOURS.map((h) => <option key={h} value={h}>{h}</option>)}
        </select>
        <span aria-hidden="true">:</span>
        <select aria-label="Minute" value={parts.m || (parts.h ? '00' : '')} onChange={(e) => set({ m: e.target.value })}>
          <option value="">MM</option>
          {minutes.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>
      {shown && <span className="hint dt24-shown">{shown}</span>}
    </>
  );
}

export function Fact({ t, v }: { t: string; v: React.ReactNode }) {
  return (
    <div>
      <dt>{t}</dt>
      <dd>{v === '' || v == null ? '—' : v}</dd>
    </div>
  );
}

export function Kpi(props: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: 'bad' }) {
  return (
    <div className={`card kpi ${props.tone === 'bad' ? 'kpi-bad' : ''}`}>
      <div className="l">{props.label}</div>
      <div className="v">{props.value}</div>
      {props.note && <div className="d">{props.note}</div>}
    </div>
  );
}

/** A centred dialog (Esc or the backdrop closes it). */
export function Dialog(props: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    // Esc closes only this pop-up, not the step drawer under it
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); props.onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [props]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`card dialog ${props.wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <h2>{props.title}<button type="button" className="btn ghost sm" onClick={props.onClose} aria-label="Close">✕</button></h2>
        {props.children}
      </div>
    </div>
  );
}

/** A reason (no-bid, cancel…) asked in a dialog, then posted. */
export function ReasonDialog(props: {
  title: string; intro: string; label: string; action: string; danger?: boolean;
  onSubmit: (reason: string) => Promise<void>; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    setError('');
    try {
      await props.onSubmit(reason.trim());
      props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <p style={{ marginTop: 0, color: 'var(--muted)' }}>{props.intro}</p>
      <Field label={props.label} required textarea value={reason} onChange={setReason} maxLength={1000} />
      {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={props.onClose}>Cancel</button>
        <button type="button" className={`btn ${props.danger ? 'danger' : 'pri'}`} disabled={busy || reason.trim().length < 3} onClick={go}>
          {busy && <span className="spin" />} {props.action}
        </button>
      </div>
    </Dialog>
  );
}

/** A small "Saved" message at the bottom of the screen after a step is saved (closes after 3 s). */
export function SavedToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      setMsg((e as CustomEvent<string>).detail);
      clearTimeout(t);
      t = setTimeout(() => setMsg(null), 3000);
    };
    window.addEventListener('step-saved', on);
    return () => { window.removeEventListener('step-saved', on); clearTimeout(t); };
  }, []);
  if (!msg) return null;
  return <div className="saved-toast" role="status" aria-live="polite"><IconCheck className="i" stroke={2.5} /> {msg}</div>;
}

/**
 * Arrow at the end of an action link: an icon, not the ↗ / → characters, whose glyphs sit off-centre
 * and make right-aligned Action columns look ragged. `up` = opens a record (↗), else goes to a step (→).
 */
export function Arr({ up }: { up?: boolean }) {
  return up ? <IconArrowUpRight className="arr" stroke={2} aria-hidden="true" /> : <IconArrowRight className="arr" stroke={2} aria-hidden="true" />;
}
