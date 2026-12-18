'use client';

import { IconDownload, IconExternalLink, IconEye, IconFileTypePdf, IconPaperclip, IconTrash, IconUpload, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, type TenderDocument } from '@/lib/types';
import { announceSaved } from './ui';

export const DOC_LABEL: Record<TenderDocument['type'], string> = {
  BID_DOCUMENT: 'Bid Document',
  TECH_SPEC: 'Technical Specification',
  BID_SUBMISSION: 'Bid Document (Submission)',
  PREBID_MOM: 'Pre-Bid MOM',
  TEC_DOCUMENT: 'TEC Document',
  ORDER_DOCUMENT: 'Order Document',
  OTHER: 'Other',
  DELIVERY_CHALLAN: 'Delivery Challan',
  ACCEPTANCE_LETTER: 'Acceptance Letter',
  TRAINING_SHEET: 'Training Attendance Sheet',
  ATP_CERTIFICATE: 'Drone Acceptance Certificate',
  ATP_PHOTO: 'ATP Test Photo',
  PERFORMANCE_CERTIFICATE: 'Performance Certificate',
  EPBG_DOCUMENT: 'ePBG',
  INVOICE_DOCUMENT: 'Invoice',
  CRAC_CERTIFICATE: 'CRAC Certificate',
  PAYMENT_DOCUMENT: 'Payment Document',
  CORRIGENDUM: 'Corrigendum',
  REPRESENTATION_LETTER: 'Representation Letter',
  BUYER_LETTER: 'Letter from the Buyer',
};

// Same choices, same order, as BID_DOCUMENT_TITLES in the backend (document-rules.ts)
const BID_TITLES = [
  'Technical Bid (BoQ Compliance, Datasheet)',
  'Experience (Supply Orders, Last 3 Years)',
  'Past Performance (Order + Performance Certificate)',
  'Bidder turnover (CA certificate, last 3 years)',
  'OEM Authorisation / OEM Declaration',
  'OEM Annual Turnover',
  'Make in India Class-1 local content certificate',
  'DPIIT Startup Recognition',
  'Udyam (MSE) Certificate',
  'Land-Border Country Declaration (GFR 144(xi))',
  'No Land-Border-Country Components Undertaking',
  'Not Banned / Debarred Undertaking',
  'GST, PAN and Incorporation Certificate',
  'ISO 9001:2015 Certificate',
  'Drone Type Certificate (QCI) and UIN',
  'Warranty Undertaking / Price Break-Up',
];
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.zip';
const MAX_BYTES = 25 * 1024 * 1024;

const kb = (n: number | null) =>
  n == null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** A 5-minute link from the server: to show in the browser, or (download) to save the file. */
const docLink = (tenderId: string, docId: string, download = false) =>
  api<{ url: string }>(`/tenders/${tenderId}/documents/${docId}/link${download ? '?download=1' : ''}`).then((r) => r.url);

/** PDFs and pictures can be shown in the page; Word, Excel and zip files can only be downloaded. */
const canPreview = (d: TenderDocument) =>
  !d.mimeType || d.mimeType === 'application/pdf' || d.mimeType.startsWith('image/') || d.fileName.toLowerCase().endsWith('.pdf');

/** Full-screen preview of a PDF or picture, with Download. Esc or Close shuts it. */
function PreviewDialog({ tenderId, doc, url, onClose }: { tenderId: string; doc: TenderDocument; url: string; onClose: () => void }) {
  const canDownload = useAuth().can('act_download.view');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const title = doc.title ?? DOC_LABEL[doc.type];
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`Preview: ${title}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <div className="grow">
            <b>{title}</b>
            <span>{doc.fileName}</span>
          </div>
          {canDownload && (
            <>
              <button type="button" className="btn sm" onClick={() => downloadDoc(tenderId, doc.id)}>
                <IconDownload className="i" stroke={1.8} /> Download
              </button>
              <a className="btn ghost sm" href={url} target="_blank" rel="noreferrer" aria-label="Open in a new tab">
                <IconExternalLink className="i" stroke={1.8} />
              </a>
            </>
          )}
          <button type="button" className="btn ghost sm" onClick={onClose} aria-label="Close preview">
            <IconX className="i" stroke={1.8} />
          </button>
        </div>
        {doc.mimeType?.startsWith('image/')
          ? <div className="modal-b img"><img src={url} alt={title} /></div>
          : <iframe className="modal-b" src={canDownload ? url : `${url}#toolbar=0&navpanes=0`} title={title} />}
      </div>
    </div>
  );
}

async function downloadDoc(tenderId: string, docId: string) {
  // The server sends it as an attachment, so the page stays where it is
  window.location.href = await docLink(tenderId, docId, true);
}

/** Preview, download and remove buttons for one document, for use in a table row. */
export function DocActions({ tender, doc, onRemove, onChanged }: {
  tender: { id: string }; doc: TenderDocument; onRemove?: (d: TenderDocument) => Promise<void>; onChanged?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const canDownload = useAuth().can('act_download.view');
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const name = doc.title ?? doc.fileName;
  return (
    <span className="docact">
      {preview && <PreviewDialog tenderId={tender.id} doc={doc} url={preview} onClose={() => setPreview(null)} />}
      {error && <span className="hint" style={{ color: 'var(--bad)' }} title={error}>Failed</span>}
      {canPreview(doc) && (
        <button type="button" className="btn sm" disabled={busy} onClick={() => run(async () => setPreview(await docLink(tender.id, doc.id)))} aria-label={`Preview ${name}`}>
          <IconEye className="i" stroke={1.8} /> Preview
        </button>
      )}
      {canDownload && (
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => run(() => downloadDoc(tender.id, doc.id))} aria-label={`Download ${name}`} title="Download">
          <IconDownload className="i" stroke={1.8} />
        </button>
      )}
      {!canDownload && !canPreview(doc) && <span className="hint" title="Ask Admin for “Download files”">No Preview</span>}
      {onRemove && (
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => run(async () => { await onRemove(doc); onChanged?.(); })} aria-label={`Remove ${name}`} title="Remove">
          {busy ? <span className="spin" /> : <IconTrash className="i" stroke={1.8} />}
        </button>
      )}
    </span>
  );
}

/** List of documents with Open (and Remove when allowed). */
export function DocList(props: {
  tender: { id: string }; docs: TenderDocument[]; canRemove?: boolean; onChanged?: () => void; empty?: string;
  /** Removes through another route (order documents); allows removing any type shown */
  onRemove?: (d: TenderDocument) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const canDownload = useAuth().can('act_download.view');

  async function remove(d: TenderDocument) {
    setBusyId(d.id);
    setError('');
    try {
      if (props.onRemove) await props.onRemove(d);
      else await api(`/tenders/${props.tender.id}/documents/${d.id}`, { method: 'DELETE' });
      props.onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  const [preview, setPreview] = useState<{ doc: TenderDocument; url: string } | null>(null);

  async function run(d: TenderDocument, action: 'preview' | 'download') {
    setError('');
    setBusyId(d.id);
    try {
      if (action === 'download') await downloadDoc(props.tender.id, d.id);
      else setPreview({ doc: d, url: await docLink(props.tender.id, d.id) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  return (
    <>
      {error && <div className="alert bad" role="alert" style={{ marginBottom: 10 }}>Error: {error}</div>}
      {preview && <PreviewDialog tenderId={props.tender.id} doc={preview.doc} url={preview.url} onClose={() => setPreview(null)} />}
      <ul className="list doclist">
        {props.docs.length === 0 && <li style={{ color: 'var(--muted)' }}>{props.empty ?? 'No Documents Yet'}</li>}
        {props.docs.map((d) => (
          <li key={d.id}>
            <span className="av" style={{ borderRadius: 8 }}>
              {d.mimeType === 'application/pdf' || !d.mimeType ? <IconFileTypePdf className="i" stroke={1.8} /> : <IconPaperclip className="i" stroke={1.8} />}
            </span>
            <div className="grow">
              <b>{d.title ?? DOC_LABEL[d.type]}</b>
              {d.duplicateOf && <span className="pill p-warn" style={{ marginLeft: 8 }}>Same file as {d.duplicateOf}</span>}
              <span>
                {[sameName(d) ? '' : d.fileName, d.size ? kb(d.size) : '', d.uploadedBy?.name ?? '', fmtDateTime(d.uploadedAt)].filter(Boolean).join(' · ')}
              </span>
            </div>
            {canPreview(d) && (
              <button type="button" className="btn sm" disabled={busyId === d.id} onClick={() => run(d, 'preview')} aria-label={`Preview ${d.title ?? d.fileName}`}>
                <IconEye className="i" stroke={1.8} /> Preview
              </button>
            )}
            {canDownload ? (
              <button type="button" className="btn ghost sm" disabled={busyId === d.id} onClick={() => run(d, 'download')} aria-label={`Download ${d.title ?? d.fileName}`} title="Download">
                <IconDownload className="i" stroke={1.8} />
              </button>
            ) : !canPreview(d) && <span className="hint" title="Ask Admin for “Download files”">No Preview · Download Not Allowed</span>}
            {props.canRemove && (props.onRemove || d.type === 'BID_SUBMISSION' || d.type === 'TEC_DOCUMENT') && (
              <button type="button" className="btn ghost sm" disabled={busyId === d.id} onClick={() => remove(d)} aria-label={`Remove ${d.title ?? d.fileName}`}>
                {busyId === d.id ? <span className="spin" /> : <IconTrash className="i" stroke={1.8} />}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Bid file type from its name, e.g. "turnover-CA.pdf" → the turnover certificate; else the file name. */
/** The title is just the file name (without its extension): don't show the name twice. */
function sameName(d: { title?: string | null; fileName: string }): boolean {
  const norm = (x: string) => x.replace(/\.[^.]+$/, '').trim().toLowerCase();
  return !!d.title && norm(d.title) === norm(d.fileName);
}

function guessBidTitle(fileName: string): string {
  const n = fileName.toLowerCase();
  const rules: [RegExp, string][] = [
    [/oem.*turnover|turnover.*oem/, 'OEM Annual Turnover'],
    [/turnover|\bca\b/, 'Bidder turnover (CA certificate, last 3 years)'],
    [/past.?perf|performance.?cert/, 'Past Performance (Order + Performance Certificate)'],
    [/experience|supply.?order/, 'Experience (Supply Orders, Last 3 Years)'],
    [/oem|authori[sz]ation/, 'OEM Authorisation / OEM Declaration'],
    [/mii|make.?in.?india|local.?content|class.?1/, 'Make in India Class-1 local content certificate'],
    [/dpiit|startup/, 'DPIIT Startup Recognition'],
    [/technical|boq|datasheet|compliance/, 'Technical Bid (BoQ Compliance, Datasheet)'],
  ];
  const hit = rules.find(([re]) => re.test(n));
  return hit && BID_TITLES.includes(hit[1]) ? hit[1] : fileName.replace(/\.[^.]+$/, '');
}

/**
 * Drop or choose files: they upload straight away, titled by file name. Bid files take the type
 * chosen beside the drop box, or one guessed from the file name.
 */
export function DocUploader(props: {
  tender: { id: string }; type: TenderDocument['type']; onDone: () => void;
  /** Upload somewhere else (order documents: /orders/:id/documents) */
  endpoint?: string;
  /** Short label for the drop box, e.g. "Attach the delivery challan" */
  label?: string;
  /** Extra form fields, e.g. { consignmentId } for a lot's challan */
  fields?: Record<string, string>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bidType, setBidType] = useState('');
  const [over, setOver] = useState(false);
  const isBid = props.type === 'BID_SUBMISSION';

  function add(files: FileList | File[] | null) {
    if (!files) return;
    const all = [...files];
    const tooBig = all.filter((f) => f.size > MAX_BYTES).map((f) => f.name);
    setError(tooBig.length ? `Larger than 25 MB, not added: ${tooBig.join(', ')}` : '');
    const picked = all.filter((f) => f.size <= MAX_BYTES).slice(0, 20)
      .map((file) => ({ file, title: isBid ? (bidType || guessBidTitle(file.name)) : file.name.replace(/\.[^.]+$/, '') }));
    if (picked.length) void upload(picked, !tooBig.length);
  }

  async function upload(list: { file: File; title: string }[], clearError = true) {
    setBusy(true);
    if (clearError) setError('');
    try {
      const fd = new FormData();
      fd.append('type', props.type);
      fd.append('titlesJson', JSON.stringify(list.map((i) => i.title)));
      Object.entries(props.fields ?? {}).forEach(([k, v]) => fd.append(k, v));
      list.forEach((i) => fd.append('files', i.file));
      await api(props.endpoint ?? `/tenders/${props.tender.id}/documents`, { body: fd });
      announceSaved(`${list.length} file${list.length === 1 ? '' : 's'} uploaded`);
      props.onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="uploader">
      {isBid && (
        <div className="up-type">
          <span className="hint">Document Type</span>
          <TitlePicker value={bidType} onChange={setBidType} auto />
        </div>
      )}
      <label className={`drop${over ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files); }}>
        <IconUpload className="i" stroke={1.8} />
        {busy ? <span><span className="spin" /> Uploading…</span>
          : <span><b>{props.label ?? 'Choose Files'}</b> or drop them here · PDF, Word, Excel, JPG, PNG, ZIP · up to 25 MB each</span>}
        <input type="file" multiple accept={ACCEPT} disabled={busy} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </label>
      {error && <div className="alert bad" role="alert" style={{ marginTop: 10 }}>Error: {error}</div>}
    </div>
  );
}

/** Dropdown of common bid document types, with "Other" for a typed name. */
function TitlePicker({ value, onChange, auto }: { value: string; onChange: (v: string) => void; auto?: boolean }) {
  const known = BID_TITLES.includes(value);
  const [other, setOther] = useState(!known && value !== '');
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      <select
        className="cin"
        aria-label="Document type"
        value={other ? '__other' : value}
        onChange={(e) => {
          if (e.target.value === '__other') { setOther(true); onChange(''); } else { setOther(false); onChange(e.target.value); }
        }}
      >
        <option value="">{auto ? 'From the File Name' : 'Choose…'}</option>
        {BID_TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
        <option value="__other">Other…</option>
      </select>
      {other && <input className="cin" aria-label="Other document type" placeholder="Name" value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}
