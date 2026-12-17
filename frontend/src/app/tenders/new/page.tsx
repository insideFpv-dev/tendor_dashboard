'use client';

import { IconFileTypePdf, IconSend, IconUpload } from '@tabler/icons-react';
import { DocActions } from '@/components/Documents';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useEffect, useState } from 'react';
import { SpecsCard, specsMissing } from '@/components/SpecsCard';
import { DateTime24 } from '@/components/ui';
import { api, errorData } from '@/lib/api';
import { fromIstInput, toIstInput } from '@/lib/ist';
import { amountError, bidNoError, placeError, rangeError } from '@/lib/rules';
import { tenderDefaults, type Tender, type TenderDocument } from '@/lib/types';

// Step 1 · Sales: upload two PDFs → check the extracted fields → send to Tech
// Most important first, in pairs (two columns): bid and deadline, what and how many, pre-bid, who, money, dates
const FIELDS: { key: string; label: string; type: 'text' | 'number' | 'date' | 'datetime-local' }[] = [
  { key: 'bidNo', label: 'Bid No', type: 'text' },
  { key: 'bidEndDate', label: 'Bid Submission Deadline', type: 'datetime-local' },
  { key: 'itemCategory', label: 'Item category', type: 'text' },
  { key: 'quantity', label: 'Quantity', type: 'number' },
  { key: 'prebidDateTime', label: 'Pre-bid date and time', type: 'datetime-local' },
  { key: 'prebidVenue', label: 'Pre-bid venue', type: 'text' },
  { key: 'customerName', label: 'Customer name', type: 'text' },
  { key: 'customerAddress', label: 'Customer address', type: 'text' },
  { key: 'emdAmount', label: 'EMD amount (₹)', type: 'number' },
  { key: 'deliveryMonths', label: 'Delivery time (months)', type: 'number' },
  { key: 'epbgPercent', label: 'ePBG %', type: 'number' },
  { key: 'epbgDuration', label: 'ePBG duration (months)', type: 'number' },
  { key: 'bidOpeningAt', label: 'Bid Live Date and Time', type: 'datetime-local' },
  { key: 'bidReleaseDate', label: 'Bid Publish Date', type: 'date' },
];
const REQUIRED = ['bidNo', 'bidEndDate'];
const PREBID_KEYS = ['prebidDateTime', 'prebidVenue'];

/** Same checks as the API; '' means fine. */
const CHECK: Record<string, (v: string) => string> = {
  bidNo: bidNoError,
  quantity: (v) => rangeError(v, 1, 1_000_000),
  emdAmount: (v) => amountError(v, { min: 0 }),
  epbgPercent: (v) => rangeError(v, 0, 100, '%'),
  epbgDuration: (v) => rangeError(v, 0, 120, ' months'),
  deliveryMonths: (v) => rangeError(v, 0.1, 120, ' months'),
  prebidVenue: placeError,
};

type Values = Record<string, string>;

export default function NewTenderPage() {
  return <Suspense><NewTender /></Suspense>;
}

function NewTender() {
  const router = useRouter();
  const draftId = useSearchParams().get('id'); // continue checking a bid uploaded earlier
  const [bidDoc, setBidDoc] = useState<File | null>(null);
  const [techSpec, setTechSpec] = useState<File | null>(null);
  const [tenderId, setTenderId] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [noPrebid, setNoPrebid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existingId, setExistingId] = useState<string | null>(null);
  const [full, setFull] = useState<Tender | null>(null);
  const fail = (e: unknown) => { setError((e as Error).message); setExistingId((errorData(e).existingId as string | undefined) ?? null); };
  // The whole bid, for the items table; saving items updates the item and quantity shown here
  const loadFull = (id: string, syncValues = false) => api<Tender>(`/tenders/${id}`).then((t) => {
    setFull(tenderDefaults(t));
    if (syncValues && t.items?.length) setValues((v) => ({ ...v, itemCategory: t.itemCategory ?? '', quantity: t.quantity != null ? String(t.quantity) : '' }));
  }).catch(() => {});
  useEffect(() => { if (tenderId) loadFull(tenderId); }, [tenderId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!draftId) return;
    api<Record<string, unknown> & { currentStep: number }>(`/tenders/${draftId}`)
      .then((t) => {
        if (t.currentStep !== 1) return router.replace(`/tenders/${draftId}`);
        setTenderId(draftId);
        setValues(toFormValues(t));
        setNoPrebid(t.prebidHeld === false);
        setMissing(FIELDS.map((f) => f.key).filter((k) => t[k] == null || String(t[k]).startsWith('DRAFT-')));
      })
      .catch((e) => setError((e as Error).message));
  }, [draftId, router]);

  // Both files in: upload and read straight away (no button)
  useEffect(() => {
    if (bidDoc && techSpec && !tenderId && !busy) void upload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bidDoc, techSpec]);

  async function upload() {
    if (!bidDoc || !techSpec) return;
    setBusy(true);
    setError('');
    setExistingId(null);
    try {
      const fd = new FormData();
      fd.append('bidDocument', bidDoc);
      fd.append('techSpec', techSpec);
      const res = await api<{ tender: Record<string, unknown>; missing: string[] }>('/tenders', { body: fd });
      setTenderId(res.tender.id as string);
      setMissing(res.missing);
      setValues(toFormValues(res.tender));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function sendToTech() {
    if (!tenderId) return;
    setBusy(true);
    setError('');
    try {
      const body = fromFormValues(values);
      if (noPrebid) { delete body.prebidDateTime; delete body.prebidVenue; }
      await api(`/tenders/${tenderId}`, { method: 'PATCH', body: { ...body, noPrebid } });
      await api(`/tenders/${tenderId}/submit`, { method: 'POST' });
      router.push(`/tenders/${tenderId}`);
    } catch (e) {
      // If it was sent after all (e.g. the reply was lost, or this is a second click), just open it
      const sent = await api<{ currentStep: number }>(`/tenders/${tenderId}`).then((t) => t.currentStep > 1).catch(() => false);
      if (sent) return router.push(`/tenders/${tenderId}`);
      fail(e);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/bids">Bids</Link> / Upload a bid</div>
          <h1>Upload a bid</h1>
          <p>Sales: upload the bid, check what the system read, then send it to Tech.</p>
        </div>
      </div>

      {error && <div className="alert bad" role="alert">Error: {error}{existingId && <> <Link href={`/tenders/${existingId}`}>Open the existing bid</Link></>}</div>}

      <div className="card">
        <h2>1. Upload the bid</h2>
        <div className="form">
          <PdfDrop id="bidDoc" label="Bid document (PDF)" hint="The system reads the bid details from this file." file={bidDoc} disabled={!!tenderId || busy} onPick={setBidDoc}
            tender={full} saved={full?.documents.find((d) => d.type === 'BID_DOCUMENT')} />
          <PdfDrop id="techSpec" label="Technical specification (PDF)" hint="Sent to Tech for their review; standard specs are read from it." file={techSpec} disabled={!!tenderId || busy} onPick={setTechSpec}
            tender={full} saved={full?.documents.find((d) => d.type === 'TECH_SPEC')} />
        </div>
        {busy && !tenderId && <p className="hint" style={{ marginTop: 10 }}><span className="spin" /> Uploading and reading the bid document…</p>}
        {!tenderId && !busy && (bidDoc || techSpec) && !(bidDoc && techSpec) && <p className="hint" style={{ marginTop: 10 }}>Uploads as soon as both files are in.</p>}
      </div>

      {tenderId && (
        <div className="card">
          <h2>
            2. Check the details read from the bid
            <small>
              {missing.length ? `${missing.length} field${missing.length === 1 ? '' : 's'} could not be read` : 'Every field was read'}
            </small>
          </h2>
          <div className="form">
            {FIELDS.filter((f) => !(noPrebid && PREBID_KEYS.includes(f.key))).map((f) => {
              const empty = missing.includes(f.key) && !values[f.key];
              const wrong = CHECK[f.key]?.(values[f.key] ?? '') ?? '';
              return (
                <Fragment key={f.key}>
                {f.key === 'prebidDateTime' || (noPrebid && f.key === 'customerName') ? (
                  <div className="field full">
                    <label className={`pb-toggle${noPrebid ? ' on' : ''}`}>
                      <input type="checkbox" checked={noPrebid} onChange={(e) => setNoPrebid(e.target.checked)} />
                      <span><b>No pre-bid meeting for this bid</b><small>{noPrebid ? 'Pre-bid is recorded as not held; no date or venue needed.' : 'Tick if the bid has no pre-bid; otherwise enter its date and venue below.'}</small></span>
                    </label>
                  </div>
                ) : null}
                <div className={`field ${empty || wrong ? 'bad' : ''}`}>
                  <label className={REQUIRED.includes(f.key) ? 'req' : ''} htmlFor={f.key}>{f.label}</label>
                  {f.type === 'datetime-local' ? (
                    <DateTime24 id={f.key} value={values[f.key] ?? ''} invalid={!!(empty || wrong)} onChange={(v) => setValues({ ...values, [f.key]: v })} />
                  ) : (
                    <input id={f.key} type={f.type} value={values[f.key] ?? ''} aria-invalid={empty || wrong ? true : undefined}
                      onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
                  )}
                  {wrong ? <span className="err">{wrong}</span> : empty && <span className="err">Not found in the PDF. Please fill this in.</span>}
                </div>
                </Fragment>
              );
            })}
            <div className="field full">
              <span className="hint">Customer name and address come from the Beneficiary: text before the first comma is the name, the rest is the address.</span>
            </div>
          </div>
          {full && <SpecsCard t={full} reload={() => loadFull(full.id)} />}
          <div className="row end" style={{ justifyContent: 'space-between' }}>
            {full && specsMissing(full.specs).length > 0
              ? <span className="send-miss">Enter the standard specs above before sending to Tech.</span>
              : <span style={{ color: 'var(--muted)' }}>Tech is notified and sees the tech spec, item, quantity and closing date only.</span>}
            <button type="button" className="btn pri" disabled={busy || !values.bidNo || !values.bidEndDate || (!!full && specsMissing(full.specs).length > 0) || FIELDS.some((f) => !(noPrebid && PREBID_KEYS.includes(f.key)) && CHECK[f.key]?.(values[f.key] ?? ''))} onClick={sendToTech}>
              {busy ? <span className="spin" /> : <IconSend className="i" stroke={1.8} />} Save and send to Tech
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// ── form value conversion ──
function toFormValues(t: Record<string, unknown>): Values {
  const v: Values = {};
  for (const f of FIELDS) {
    const raw = t[f.key];
    if (raw == null) continue;
    // Show the stored UTC value as IST (was: UTC sliced, so 2:00 pm showed as 8:30 am)
    if (f.type === 'date' || f.type === 'datetime-local') v[f.key] = toIstInput(String(raw), f.type);
    else v[f.key] = String(raw);
  }
  if (v.bidNo?.startsWith('DRAFT-')) v.bidNo = '';
  return v;
}

function fromFormValues(v: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS) {
    const raw = v[f.key];
    if (!raw) continue;
    if (f.type === 'number') out[f.key] = Number(raw);
    else if (f.type === 'date' || f.type === 'datetime-local') out[f.key] = fromIstInput(raw); // typed as IST
    else out[f.key] = raw;
  }
  return out;
}

/** A drop box for one PDF: click to choose or drag it in; shows the chosen file. */
function PdfDrop({ id, label, hint, file, disabled, onPick, tender, saved }: {
  id: string; label: string; hint: string; file: File | null; disabled: boolean; onPick: (f: File | null) => void;
  /** Already uploaded with this bid (opening a saved bid to check and send): shown with Preview and Download */
  tender?: { id: string } | null; saved?: TenderDocument;
}) {
  const [over, setOver] = useState(false);
  const pick = (f: File | undefined | null) => { if (f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) onPick(f); };
  if (saved && tender && !file) {
    return (
      <div className="field uploader">
        <label className="req">{label}</label>
        <div className="drop has saved-doc">
          <IconFileTypePdf className="i" stroke={1.8} />
          <span className="grow"><b>{saved.fileName}</b>{saved.size ? ` · ${Math.round(saved.size / 1024)} KB` : ''} · Uploaded</span>
          <DocActions tender={tender} doc={saved} />
        </div>
        <span className="hint">{hint}</span>
      </div>
    );
  }
  return (
    <div className="field uploader">
      <label className="req" htmlFor={id}>{label}</label>
      <label className={`drop${over ? ' over' : ''}${file ? ' has' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) pick(e.dataTransfer.files[0]); }}>
        <IconUpload className="i" stroke={1.8} />
        {file ? <span><b>{file.name}</b> · {Math.round(file.size / 1024)} KB</span> : <span><b>Choose a PDF</b> or drop it here</span>}
        <input id={id} type="file" accept="application/pdf" disabled={disabled} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      <span className="hint">{hint}</span>
    </div>
  );
}
