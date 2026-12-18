'use client';

import { IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { fmtRange, fromIstInput, toIstInput } from '@/lib/ist';
import { amountError, futureError, placeError } from '@/lib/rules';
import { fmtDateTime, inr, SPEC_LABEL, type SpecRow, type Tender } from '@/lib/types';
import { DocList, DocUploader } from './Documents';
import { Margin } from './Margin';
import { CompanyDocsOnBid, usePerItem } from './TenderExtras';
import { PeoplePicker } from './PeoplePicker';
import { announceSaved, Choice, stepDone, Field, Footer, ofRole, useEmployees, useStep } from './ui';

type Props = { tender: Tender; onDone: () => void };

// ───────────── Step 2 · Tech: feasibility ─────────────


/** path 'review-edit': Tech changes its decision after Yes (before applying on GeM). */
export function ReviewForm({ tender, onDone, path = 'review' }: Props & { path?: 'review' | 'review-edit' }) {
  const { submit, error, busy } = useStep(tender.id, onDone);
  const [decision, setDecision] = useState<'YES' | 'NO' | 'ON_HOLD' | null>(null);
  const [reason, setReason] = useState('');
  const [reviewOn, setReviewOn] = useState('');

  return (
    <>
      <div className="form">
        <div className="field full">
          <Choice label="Decision" value={decision} onChange={setDecision}
            options={[{ value: 'YES', label: 'Yes, We Can', tone: 'good' }, { value: 'NO', label: 'No', tone: 'bad' }, { value: 'ON_HOLD', label: 'On Hold', tone: 'warn' }]} />
          <span className="hint">
            {decision === 'NO' ? 'Closes the bid as no-bid.' : decision === 'ON_HOLD' ? 'Parks the bid until the review date; you get a reminder that day.'
              : 'Yes moves it to cost price.'}
          </span>
        </div>
        {decision && decision !== 'YES' && <Field label="Reason" required full textarea value={reason} onChange={setReason} maxLength={1000} />}
        {decision === 'ON_HOLD' && <Field label="Review on" type="date" value={reviewOn} onChange={setReviewOn} hint="Leave empty for 3 days from today." />}
      </div>
      <Footer error={error} busy={busy} label="Save decision"
        note={missingNote([[!!decision, 'the decision (Yes, No or On hold)'], [!decision || decision === 'YES' || reason.trim().length >= 3, 'the reason']])}
        disabled={!decision || (decision !== 'YES' && reason.trim().length < 3)}
        // No spec requirement rows any more (the standard specs cover them): sent as a quick decision
        onClick={() => submit(path, {
          quick: true,
          decision, reason: decision === 'YES' ? undefined : reason.trim(), reviewOn: fromIstInput(reviewOn),
        })} />
    </>
  );
}

// ───────────── Step 3 · Tech: cost price and BOM ─────────────

export function CostForm({ tender, onDone }: Props) {
  const { submit, error, busy } = useStep(tender.id, onDone);
  const [items, setItems] = useState(
    tender.bomItems.length
      ? tender.bomItems.map((b) => ({ description: b.description, make: b.make ?? '', quantity: String(b.quantity) }))
      : [{ description: '', make: '', quantity: '1' }],
  );
  const [costPrice, setCostPrice] = useState(tender.costPrice ?? '');
  const per = usePerItem(tender, 'costPerUnit');
  const update = (i: number, k: string, v: string) => setItems(items.map((it, j) => (j === i ? { ...it, [k]: v } : it)));
  const lines = items.filter((i) => i.description.trim());

  return (
    <>
      <h3 className="sub">Bill of Materials<span className="hint">(optional)</span></h3>
      <div className="tw" style={{ margin: '0 -20px 12px' }}>
        <table>
          <thead><tr><th>Item Description</th><th>Manufacturer / Brand</th><th style={{ width: 120 }}>Quantity</th><th style={{ width: 48 }} /></tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td><input className="cin" aria-label={`Item ${i + 1}`} placeholder="e.g. Brushless motor 2207" value={it.description} maxLength={300} onChange={(e) => update(i, 'description', e.target.value)} /></td>
                <td><input className="cin" aria-label={`Manufacturer ${i + 1}`} placeholder="e.g. T-Motor" value={it.make} maxLength={120} onChange={(e) => update(i, 'make', e.target.value)} /></td>
                <td><input className="cin" aria-label={`Quantity ${i + 1}`} type="number" min={1} value={it.quantity} onChange={(e) => update(i, 'quantity', e.target.value)} /></td>
                <td>
                  <button type="button" className="btn ghost sm" aria-label={`Remove line ${i + 1}`} disabled={items.length === 1}
                    onClick={() => setItems(items.filter((_, j) => j !== i))}><IconTrash className="i" stroke={1.8} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn sm" onClick={() => setItems([...items, { description: '', make: '', quantity: '1' }])}><IconPlus className="i" stroke={2} /> Add Line</button>
      {per.has ? (
        <div style={{ marginTop: 18 }}>
          <h3 className="sub">Cost per Unit, per Item</h3>
          <p className="hint" style={{ margin: '0 0 8px' }}>The total cost price is worked out from these. Sales does not see them.</p>
          {per.table('Cost')}
        </div>
      ) : (
        <div className="form" style={{ marginTop: 18 }}>
          <Field label="Cost price (₹)" required type="number" inputMode="numeric" min={1} value={costPrice} onChange={setCostPrice}
            error={amountError(costPrice)} hint="Total cost to supply the full quantity. Sales does not see this." />
        </div>
      )}
      <Footer error={error} busy={busy} label="Save cost price" highlight
        note={missingNote([
          [per.has ? per.complete && !per.bad : !!costPrice && !amountError(costPrice), per.has ? 'the cost per unit for every item' : 'the cost price'],
          [!lines.some((i) => !(Number(i.quantity) >= 1)), 'a quantity for every BOM line'],
        ])}
        disabled={(per.has ? !per.complete || per.bad : !costPrice || !!amountError(costPrice)) || lines.some((i) => !(Number(i.quantity) >= 1))}
        onClick={() => submit('cost', {
          ...(per.has ? { prices: per.body } : { costPrice: Number(costPrice) }),
          items: lines.map((i) => ({ description: i.description.trim(), make: i.make.trim() || undefined, quantity: Number(i.quantity) })),
        })} />
    </>
  );
}

/**
 * The note under a form's button: what is still missing, from its checks (each [done, what is missing]),
 * so the reason a step isn't complete changes as the user fills it in. All done: the `ready` text.
 */
export function missingNote(checks: [boolean, string][], ready?: string): string | undefined {
  const left = checks.filter(([ok]) => !ok).map(([, what]) => what);
  if (!left.length) return ready;
  const list = left.length === 1 ? left[0]! : `${left.slice(0, -1).join(', ')} and ${left[left.length - 1]}`;
  return `Missing: ${list}.`;
}

/**
 * A Google Drive folder for the application documents: once linked, the dashboard copies its PDFs
 * in (straight away, every 10 minutes, and each time this form opens).
 */
function DriveFolder({ tender, onDone }: { tender: Tender; onDone: () => void }) {
  const linked = !!tender.appDriveUrl;
  const [editing, setEditing] = useState(!linked);
  const [url, setUrl] = useState(tender.appDriveUrl ?? '');
  const [busy, setBusy] = useState<'' | 'save' | 'fetch' | 'remove'>('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  async function run(kind: 'save' | 'fetch' | 'remove', fn: () => Promise<{ added?: number } | undefined>) {
    setBusy(kind); setError(''); setNote('');
    try {
      const r = await fn();
      if (kind !== 'remove') setNote(r?.added ? `${r.added} new PDF${r.added === 1 ? '' : 's'} fetched.` : 'No new PDFs in the folder.');
      if (kind !== 'fetch') setEditing(kind === 'remove');
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }
  const save = () => run('save', () => api<{ added?: number }>(`/tenders/${tender.id}/app-drive`, { method: 'PUT', body: { url } }));
  const fetchNow = (quiet = false) => quiet
    ? api<{ added: number }>(`/tenders/${tender.id}/app-drive/fetch`, { method: 'POST' }).then((r) => { if (r.added) onDone(); }).catch(() => undefined)
    : run('fetch', () => api<{ added: number }>(`/tenders/${tender.id}/app-drive/fetch`, { method: 'POST' }));

  // Opening the form checks the folder for new files
  useEffect(() => { if (linked) void fetchNow(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <div className="ap-drive">
      <div className="ap-drive-h"><b>Google Drive Folder</b><span className="muted">PDFs in the folder are added here automatically.</span></div>
      {editing ? (
        <div className="ap-drive-row">
          <input type="url" placeholder="https://drive.google.com/drive/folders/…" value={url} onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && url.trim()) save(); }} aria-label="Google Drive folder link" />
          <button type="button" className="btn pri sm" disabled={!url.trim() || !!busy} onClick={save}>{busy === 'save' ? 'Linking…' : 'Link Folder'}</button>
          {linked && <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => { setEditing(false); setUrl(tender.appDriveUrl ?? ''); setError(''); }}>Cancel</button>}
        </div>
      ) : (
        <div className="ap-drive-row">
          <a className="ap-drive-link" href={tender.appDriveUrl!} target="_blank" rel="noreferrer noopener">{tender.appDriveUrl}</a>
          <button type="button" className="btn sm" disabled={!!busy} onClick={() => fetchNow()}>{busy === 'fetch' ? 'Fetching…' : 'Fetch Now'}</button>
          <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => setEditing(true)}>Change</button>
          <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => run('remove', () => api(`/tenders/${tender.id}/app-drive`, { method: 'PUT', body: { url: '' } }))}>Remove</button>
        </div>
      )}
      {linked && !editing && <p className="hint">{tender.appDriveSyncedAt ? `Last checked ${fmtDateTime(tender.appDriveSyncedAt)}` : 'Not checked yet'} · checked again every 10 minutes. Fetched files stay here if they are removed from Drive.</p>}
      {editing && <p className="hint">Share the folder with the dashboard’s Google account (Viewer). Only PDFs directly in the folder are fetched.</p>}
      {note && <p className="hint" style={{ color: 'var(--good)' }}>{note}</p>}
      {(error || (linked && !editing && tender.appDriveError)) && <p className="hint" style={{ color: 'var(--bad)' }}>{error || tender.appDriveError}</p>}
    </div>
  );
}

// ───────────── Step 4 · Sales: apply on GeM ─────────────

export function ApplyForm({ tender, onDone }: Props) {
  const { submit, error, busy } = useStep(tender.id, onDone);
  const [price, setPrice] = useState(tender.quotedPrice ?? '');
  const [company, setCompany] = useState(0);
  const per = usePerItem(tender, 'quotedPerUnit');
  const docs = tender.documents.filter((d) => d.type === 'BID_SUBMISSION');
  const total = docs.length + company;
  const priced = per.has ? per.complete && !per.bad : !!price && !amountError(price);
  const quote = per.has ? per.total : Number(price);
  const checks: [boolean, string][] = [[total > 0, 'At Least One Document Attached'], [docs.every((d) => !!d.title), 'Uploaded Documents Have a Type'], [priced, 'Quoted Price Entered']];

  // Autosave the quoted price (or per-unit prices) 0.8 s after typing stops; 'Mark as Applied' is still separate
  const draftKey = per.has ? JSON.stringify(per.body.filter((p) => p.perUnit > 0)) : String(price);
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveErr, setSaveErr] = useState('');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!per.has && (!price || amountError(price))) return;
    if (per.has && per.bad) return;
    setSaved('saving');
    const timer = setTimeout(() => {
      api(`/tenders/${tender.id}/quote-draft`, { method: 'PUT', body: per.has ? { prices: per.body.filter((p) => p.perUnit > 0) } : { quotedPrice: Number(price) } })
        .then(() => { setSaved('saved'); onDone(); }).catch((e) => { setSaveErr((e as Error).message); setSaved('error'); });
    }, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
  return (
    <>
      <div className="ap-layout"><div>
      <div className="ap-panel">
        <div className="ap-ph">
          <div><h3>Application Documents</h3><p>Bid-specific documents, each with its document type.</p></div>
          <span className="muted" style={{ fontSize: 12 }}>{docs.length} file{docs.length === 1 ? '' : 's'}</span>
        </div>
        <details className="ap-req">
          <summary>Document requirements from the bid and ATC</summary>
          <p>Technical bid, experience, past performance, bidder and OEM turnover, OEM declaration, Make in India Class-1 certificate, DPIIT and Udyam certificates, land-border and not-banned undertakings, GST / PAN / incorporation, ISO 9001, and the drone type certificate or warranty undertaking if asked. More can be added until final bidding.</p>
        </details>
        <DriveFolder tender={tender} onDone={onDone} />
        <DocUploader tender={tender} type="BID_SUBMISSION" label="Choose files or drag and drop" onDone={onDone} />
        <div style={{ marginTop: 10 }}><DocList tender={tender} docs={docs} canRemove onChanged={onDone} empty="No application documents uploaded." /></div>
      </div>

      <CompanyDocsOnBid t={tender} editable panel onCount={setCompany} />
      </div>

      <aside className="ap-panel ap-sum">
        {tender.emdExempt && <div className="ap-note"><b>EMD exemption · recorded on the tender</b>Attach the DPIIT recognition from Company documents, and check the exemption against the bid conditions.</div>}
        {per.has ? (
          <div style={{ marginTop: 16 }}>
            <h3 className="sub">Quoted Price per Unit, per Item</h3>
            {per.table('Quoted')}
            <Margin price={String(per.total)} cost={tender.costPrice} />
          </div>
        ) : (
          <div className="ap-quote">
            <label htmlFor="ap-price">Quoted Price (₹)<span className="req-star">*</span></label>
            <div className="ap-money">₹<input id="ap-price" type="number" inputMode="numeric" min={1} placeholder="0" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={!!(price && amountError(price))} /></div>
            <p className="hint" style={{ margin: '6px 0 0' }}>{price && amountError(price) ? <span style={{ color: 'var(--bad)' }}>{amountError(price)}</span> : <>Total price entered on GeM, for the full quantity{tender.quantity && Number(price) > 0 ? ` · ${inr(Math.round(Number(price) / tender.quantity))} per unit` : ''}.</>}</p>
            <Margin price={price} cost={tender.costPrice} />
          </div>
        )}
        <div className="ap-stat"><span className="muted">Recorded Quotation</span><b>{quote > 0 ? inr(quote) : '—'}</b></div>
        {saved !== 'idle' && <p className={`hint ap-saved ${saved}`}>{saved === 'saving' ? 'Saving…' : saved === 'saved' ? '✓ Saved' : `Price not saved: ${saveErr || 'check the connection'}`}</p>}
        <h3 className="sub" style={{ marginTop: 16 }}>Submission Checklist</h3>
        <div className="ap-checks">{checks.map(([ok, l]) => <div key={l} className={ok ? 'ok' : ''}><i>{ok ? '✓' : ''}</i>{l}</div>)}</div>
        <p className="hint" style={{ marginBottom: 0 }}>Mark as applied only after submitting on GeM. This is the internal record, not the GeM submission.</p>
      </aside></div>

      <Footer error={error} busy={busy} label="Mark as applied on GeM"
        note={missingNote([
          [total > 0, 'an application document'],
          [docs.every((d) => !!d.title), 'a type for every uploaded document'],
          [priced, per.has ? 'the quoted price for every item' : 'the quoted price'],
        ], 'Ready to record the GeM submission.')}
        disabled={!total || !priced}
        onClick={() => submit('apply', per.has ? { prices: per.body } : { quotedPrice: Number(price) })} />
    </>
  );
}

// ───────────── Step 5 · Sales: pre-bid (required) ─────────────

export function PrebidForm({ tender, onDone }: Props) {
  const { submit, error, busy } = useStep(tender.id, onDone);
  const employees = useEmployees();
  const initialKind = tender.prebidHeld === false ? 'no_prebid' : tender.prebidAttending === true ? 'attending' : tender.prebidAttending === false ? 'not_attending' : null;
  const [kind, setKind] = useState<'attending' | 'not_attending' | 'no_prebid' | null>(initialKind);
  const [when, setWhen] = useState(toIstInput(tender.prebidDateTime, 'datetime-local'));
  const [venue, setVenue] = useState(tender.prebidVenue ?? '');
  const [reason, setReason] = useState(tender.prebidSkipReason ?? '');
  const [ids, setIds] = useState<string[]>(tender.prebidAttendees.map((a) => a.user.id));
  const [others, setOthers] = useState<string[]>(tender.prebidOtherAttendees ?? []);
  const needsPlace = kind === 'attending';
  const ok = kind === 'no_prebid' || (kind === 'not_attending' && reason.trim().length >= 3)
    || (kind === 'attending' && !!when && !!venue.trim() && !placeError(venue) && ids.length + others.length > 0);

  return (
    <>
      <div className="form">
        <div className="field full">
          <Choice label="Pre-bid meeting" value={kind} onChange={setKind}
            options={[{ value: 'attending', label: 'We Are Attending', tone: 'good' }, { value: 'not_attending', label: 'Not Attending', tone: 'bad' }, { value: 'no_prebid', label: 'No Pre-Bid for This Bid', tone: 'warn' }]} />
        </div>
        {kind && kind !== 'no_prebid' && (
          <>
            <Field label="Date and time" required={needsPlace} type="datetime-local" value={when} onChange={setWhen} />
            <Field label="Place" required={needsPlace} value={venue} onChange={setVenue} error={placeError(venue)} maxLength={200} />
          </>
        )}
        {kind === 'attending' && (
          <PeoplePicker label="Who will attend" required options={ofRole(employees, 'Sales')} value={ids} onChange={setIds}
            allowOthers others={others} onOthersChange={setOthers}
            placeholder="Type a name and press Enter, or pick from Sales" emptyText="Type a name and press Enter"
            hint="People with a login get the date and place and a reminder the day before." />
        )}
        {kind === 'not_attending' && <Field label="Reason for not attending" required full value={reason} onChange={setReason} maxLength={1000} />}
      </div>
      <Footer error={error} busy={busy} label={initialKind ? 'Update Pre-Bid' : 'Save Pre-Bid'} disabled={!ok}
        note={!kind ? 'Missing: whether there is a pre-bid and if we attend.'
          : kind === 'attending' ? missingNote([[!!when, 'the date and time'], [!!venue.trim() && !placeError(venue), 'the place'], [ids.length + others.length > 0, 'who will attend']],
            'Then attach the minutes of the meeting (MOM): the step finishes once it is in.')
          : kind === 'not_attending' ? missingNote([[reason.trim().length >= 3, 'the reason for not attending']]) : undefined}
        onClick={() => submit('prebid', {
          kind,
          prebidDateTime: kind !== 'no_prebid' ? fromIstInput(when) : undefined,
          prebidVenue: kind !== 'no_prebid' && venue.trim() ? venue.trim() : undefined,
          reason: kind === 'not_attending' ? reason.trim() : undefined,
          attendeeIds: kind === 'attending' ? ids : [],
          otherAttendees: kind === 'attending' ? others : [],
        })} />
    </>
  );
}

// ───────────── Step 6 · TEC team: Sales half ─────────────

/**
 * Step 6 · the TEC team in one form: dates (from and to, no time), place, project manager and the
 * attendees. Sales fills its half, Tech its own; someone with both permissions saves both at once.
 */
export function TecTeamForm({ tender, onDone, sales, tech }: Props & { sales: boolean; tech: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const employees = useEmployees();
  const [from, setFrom] = useState(toIstInput(tender.tecDateTime, 'date'));
  const [to, setTo] = useState(toIstInput(tender.tecDateTo ?? tender.tecDateTime, 'date'));
  const [venue, setVenue] = useState(tender.tecVenue ?? '');
  const [pm, setPm] = useState(tender.projectManager?.id ?? '');
  const [ids, setIds] = useState<string[]>(tender.tecAttendees.filter((a) => a.side === 'SALES').map((a) => a.user.id));
  const [others, setOthers] = useState<string[]>(tender.tecOtherSales ?? []);
  const [techIds, setTechIds] = useState<string[]>(tender.tecAttendees.filter((a) => a.side === 'TECH').map((a) => a.user.id));
  const [techOthers, setTechOthers] = useState<string[]>(tender.tecOtherTech ?? []);
  const pmChoices = [...ofRole(employees, 'Tech'), ...ofRole(employees, 'Sales')];
  const today = toIstInput(new Date().toISOString(), 'date');
  const fromErr = from && from < today ? 'The TEC Can’t Start Before Today' : '';
  const toErr = from && to && to < from ? 'Can’t Be Before the Start Date' : '';
  const salesOk = !!from && !!venue.trim() && !!pm && ids.length + others.length > 0 && !fromErr && !toErr && !placeError(venue);
  const techOk = techIds.length + techOthers.length > 0;
  const ok = (!sales || salesOk) && (!tech || techOk);
  const saved = sales ? !!tender.tecDateTime && !!tender.projectManager : tender.tecAttendees.some((a) => a.side === 'TECH');

  async function save() {
    setBusy(true);
    setError('');
    try {
      if (sales) {
        await api(`/tenders/${tender.id}/tec-sales`, { method: 'POST', body: {
          tecDateTime: fromIstInput(from), tecDateTo: fromIstInput(to || from), tecVenue: venue.trim(), projectManagerId: pm, salesAttendeeIds: ids, otherSalesAttendees: others,
        } });
      }
      if (tech) await api(`/tenders/${tender.id}/tec-tech`, { method: 'POST', body: { techAttendeeIds: techIds, otherTechAttendees: techOthers } });
      announceSaved('TEC Team Saved');
      stepDone();
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!sales && (
        <dl className="facts" style={{ marginBottom: 14 }}>
          <div><dt>TEC Dates</dt><dd>{tender.tecDateTime ? fmtRange(tender.tecDateTime, tender.tecDateTo) : 'Not Set Yet by Sales'}</dd></div>
          <div><dt>TEC Place</dt><dd>{tender.tecVenue ?? 'Not Set Yet by Sales'}</dd></div>
        </dl>
      )}
      <div className="form">
        {sales && (
          <>
            <Field label="TEC from" required type="date" value={from} onChange={(v) => { setFrom(v); if (!to || to < v) setTo(v); }} error={fromErr} />
            <Field label="TEC to" required type="date" value={to} onChange={setTo} error={toErr} hint="Same as From for a one-day TEC." />
            <Field label="TEC place" required value={venue} onChange={setVenue} error={placeError(venue)} maxLength={200} />
            <div className="field">
              <label className="req" htmlFor="pm">Project Manager</label>
              <select id="pm" value={pm} onChange={(e) => setPm(e.target.value)}>
                <option value="">Choose…</option>
                {['Tech', 'Sales'].map((role) => (
                  <optgroup key={role} label={role}>
                    {pmChoices.filter((e) => e.role.name === role).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <PeoplePicker label="Attending from Sales" required options={ofRole(employees, 'Sales')} value={ids} onChange={setIds}
              allowOthers others={others} onOthersChange={setOthers}
              placeholder="Type a name and press Enter, or pick from Sales" emptyText="Type a name and press Enter" />
          </>
        )}
        {tech && (
          <PeoplePicker label="Attending from Tech" required options={ofRole(employees, 'Tech')} value={techIds} onChange={setTechIds}
            allowOthers others={techOthers} onOthersChange={setTechOthers}
            placeholder="Type a name and press Enter, or pick from Tech" emptyText="Type a name and press Enter"
            hint="For the presentation or demonstration. People with a login get a reminder the day before." />
        )}
      </div>
      <Footer error={error} busy={busy} label={saved ? 'Update TEC Team' : 'Save TEC Team'} disabled={!ok}
        note={missingNote([
          ...(sales ? [[!!from && !fromErr, 'the TEC start date'], [!toErr, 'a valid end date'], [!!venue.trim() && !placeError(venue), 'the TEC place'], [!!pm, 'the project manager'], [ids.length + others.length > 0, 'who attends from Sales']] as [boolean, string][] : []),
          ...(tech ? [[techOk, 'who attends from Tech']] as [boolean, string][] : []),
        ], sales && !tech ? 'Tech picks its own attendees. The step is done when both are in.' : !sales && tech ? 'Sales sets the dates, place and project manager.' : undefined)}
        onClick={save} />
    </>
  );
}

// ───────────── Step 7 · Sales: competitors taking part ─────────────

interface CompetitorOption { id: string; name: string; aliases: string[] }

export function CompetitorsForm({ tender, onDone }: Props) {
  const { submit, error, busy } = useStep(tender.id, onDone);
  const [all, setAll] = useState<CompetitorOption[]>([]);
  const [picked, setPicked] = useState<{ competitorId?: string; name: string }[]>(
    tender.competitors.filter((c) => !c.isUs).map((c) => ({ competitorId: c.competitorId, name: c.competitor.name })),
  );
  const [q, setQ] = useState('');
  useEffect(() => {
    api<CompetitorOption[]>('/competitors').then(setAll).catch(() => {});
  }, []);
  const term = q.trim().toLowerCase();
  const matches = useMemo(() => all
    .filter((c) => !picked.some((p) => p.competitorId === c.id))
    .filter((c) => !term || c.name.toLowerCase().includes(term) || c.aliases.some((a) => a.toLowerCase().includes(term)))
    .slice(0, 8), [all, picked, term]);
  const exact = all.find((c) => c.name.toLowerCase() === term || c.aliases.some((a) => a.toLowerCase() === term));

  function add(c?: CompetitorOption) {
    if (c) setPicked([...picked, { competitorId: c.id, name: c.name }]);
    else if (q.trim() && !picked.some((p) => p.name.toLowerCase() === term)) setPicked([...picked, { name: q.trim() }]);
    setQ('');
  }

  return (
    <>
      <div className="field">
        <label className="req" htmlFor="comp-q">Competitors at the TEC</label>
        <div className="pp-box">
          {picked.map((p, i) => (
            <span key={i} className={`pp-chip ${p.competitorId ? '' : 'other'}`}>
              {p.name}{!p.competitorId && <small>new</small>}
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPicked(picked.filter((_, j) => j !== i))}><IconX size={14} /></button>
            </span>
          ))}
          <span className="pp-in">
            <input id="comp-q" value={q} placeholder="Type a name or alias" onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(exact ?? matches[0]); } }} />
          </span>
        </div>
        {term && (
          <ul className="pp-list" style={{ position: 'static', marginTop: 4 }}>
            {matches.map((c) => (
              <li key={c.id} className="pp-opt" onMouseDown={(e) => { e.preventDefault(); add(c); }}>
                {c.name}{c.aliases.length > 0 && <span className="hint"> · also {c.aliases.join(', ')}</span>}
              </li>
            ))}
            {!exact && <li className="pp-opt add" onMouseDown={(e) => { e.preventDefault(); add(); }}><IconPlus size={14} /> Add “{q.trim()}” as a new competitor</li>}
          </ul>
        )}
        <span className="hint">Picked from the Competitors list, so the same company isn’t entered twice. insideFPV is added automatically.</span>
      </div>
      <Footer error={error} busy={busy} label="Save competitors" disabled={!picked.length} note={missingNote([[picked.length > 0, 'at least one competitor']])}
        onClick={() => submit('competitors', { competitors: picked.map((p) => (p.competitorId ? { competitorId: p.competitorId } : { name: p.name })) })} />
    </>
  );
}

// ───────────── Step 8 · Sales: who qualified ─────────────

export function QualificationForm({ tender, onDone }: Props) {
  const { submit, error, busy } = useStep(tender.id, onDone);
  const others = tender.competitors.filter((c) => !c.isUs);
  const [we, setWe] = useState<'YES' | 'NO' | null>(tender.qualified == null ? null : tender.qualified ? 'YES' : 'NO');
  const [reason, setReason] = useState(tender.disqualifyReason ?? '');
  const [deadline, setDeadline] = useState('');
  const [q, setQ] = useState<Record<string, boolean | undefined>>(Object.fromEntries(others.map((c) => [c.competitorId, c.qualified ?? undefined])));
  const allMarked = others.every((c) => q[c.competitorId] !== undefined);
  return (
    <>
      <div className="form">
        <Choice label="Was insideFPV qualified?" value={we} onChange={setWe} options={[{ value: 'YES', label: 'Yes', tone: 'good' }, { value: 'NO', label: 'No', tone: 'bad' }]} />
        {we === 'NO' && <Field label="Reason" required value={reason} onChange={setReason} maxLength={1000} />}
        {we === 'NO' && <Field label="Representation deadline" type="datetime-local" value={deadline} onChange={setDeadline}
          hint={deadline ? 'The bid stays open while the representation is pending.' : 'From GeM. Leave empty if there is no window: the bid closes as disqualified.'} />}
      </div>
      <h3 className="sub" style={{ marginTop: 16 }}>Competitors</h3>
      <div className="tw" style={{ margin: '0 -20px 8px' }}>
        <table>
          <thead><tr><th>Competitor</th><th style={{ width: 260 }}>Technical Result</th></tr></thead>
          <tbody>
            {others.map((c) => (
              <tr key={c.competitorId}>
                <td className="t">{c.competitor.name}</td>
                <td>
                  <div className="chips" role="group" aria-label={`Did ${c.competitor.name} qualify?`}>
                    <button type="button" className="chip" aria-pressed={q[c.competitorId] === true} onClick={() => setQ({ ...q, [c.competitorId]: true })}>Qualified</button>
                    <button type="button" className="chip" aria-pressed={q[c.competitorId] === false} onClick={() => setQ({ ...q, [c.competitorId]: false })}>Not Qualified</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Footer error={error} busy={busy} label="Save TEC result" disabled={!we || !allMarked || (we === 'NO' && reason.trim().length < 3)}
        note={missingNote([[!!we, 'whether insideFPV qualified'], [allMarked, 'qualified or not for every competitor'], [we !== 'NO' || reason.trim().length >= 3, 'the reason for disqualification']])}
        onClick={() => submit('qualification', {
          weQualified: we === 'YES', disqualifyReason: we === 'NO' ? reason.trim() : undefined,
          representationDeadline: we === 'NO' ? fromIstInput(deadline) : undefined,
          bidders: others.map((c) => ({ competitorId: c.competitorId, qualified: q[c.competitorId]! })),
        })} />
    </>
  );
}

// ───────────── Step 9 · Sales: final prices → L1, L2, L3 ─────────────

export function FinalForm({ tender, onDone }: Props) {
  const { submit, error, busy } = useStep(tender.id, onDone);
  const rows = tender.competitors.filter((c) => c.isUs || c.qualified !== false);
  const [price, setPrice] = useState<Record<string, string>>(
    Object.fromEntries(rows.map((c) => [c.competitorId, c.finalPrice ?? (c.isUs ? tender.quotedPrice ?? '' : '')])),
  );
  const priced = rows.map((c) => ({ id: c.competitorId, p: Number(price[c.competitorId]) })).filter((x) => x.p > 0).sort((a, b) => a.p - b.p);
  const rank: Record<string, number> = {};
  priced.forEach((x, i) => (rank[x.id] = i > 0 && x.p === priced[i - 1]!.p ? rank[priced[i - 1]!.id]! : i + 1));
  const us = rows.find((c) => c.isUs);
  const outcome = us && rank[us.competitorId] ? (rank[us.competitorId] === 1 ? 'Won' : 'Lost') : null;
  const bad = rows.some((c) => price[c.competitorId] && amountError(price[c.competitorId]!));

  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>Enter each qualified bidder’s final price. The lowest is L1. Leave a price empty if it isn’t known.</p>
      <div className="tw" style={{ margin: '0 -20px 12px' }}>
        <table>
          <thead><tr><th style={{ width: 70 }}>Rank</th><th>Bidder</th><th style={{ width: 240 }}>Final Price (₹)</th></tr></thead>
          <tbody>
            {[...rows].sort((a, b) => (rank[a.competitorId] ?? 99) - (rank[b.competitorId] ?? 99)).map((c) => (
              <tr key={c.competitorId}>
                <td className="t">{rank[c.competitorId] ? `L${rank[c.competitorId]}` : '—'}</td>
                <td className={c.isUs ? 't' : ''}>{c.competitor.name}{c.isUs && <span className="pill p-info" style={{ marginLeft: 8 }}>Us</span>}</td>
                <td>
                  <input className="cin" type="number" min={1} inputMode="numeric" aria-label={`Final price, ${c.competitor.name}`} value={price[c.competitorId] ?? ''}
                    onChange={(e) => setPrice({ ...price, [c.competitorId]: e.target.value })} />
                  {c.isUs && <Margin price={price[c.competitorId]} cost={tender.costPrice} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {outcome && (
        <div className={`alert ${outcome === 'Won' ? 'good' : 'bad'}`} role="status">
          <b>Result: {outcome}.</b> {outcome === 'Won' ? 'insideFPV is L1. Next: the supply order.' : 'Another bidder is L1. The bid closes as lost.'}
        </div>
      )}
      <Footer error={error} busy={busy} label="Save final prices" disabled={!us || !price[us.competitorId] || bad}
        note={missingNote([[!!us && !!price[us.competitorId], 'insideFPV’s final price'], [!bad, 'valid amounts']])}
        onClick={() => submit('final', { bidders: rows.map((c) => ({ competitorId: c.competitorId, finalPrice: price[c.competitorId] ? Number(price[c.competitorId]) : undefined })) })} />
    </>
  );
}

