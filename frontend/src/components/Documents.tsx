'use client';

import { IconDownload, IconExternalLink, IconEye, IconFileTypePdf, IconPaperclip, IconTrash, IconUpload, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, type TenderDocument } from '@/lib/types';

export const DOC_LABEL: Record<TenderDocument['type'], string> = {
  BID_DOCUMENT: 'Bid document',
  TECH_SPEC: 'Technical specification',
  BID_SUBMISSION: 'Bid document (submission)',
  TEC_DOCUMENT: 'TEC document',
  ORDER_DOCUMENT: 'Order document',
  OTHER: 'Other',
  DELIVERY_CHALLAN: 'Delivery challan',
  ACCEPTANCE_LETTER: 'Acceptance letter',
  TRAINING_SHEET: 'Training attendance sheet',
  ATP_CERTIFICATE: 'Drone acceptance certificate',
  ATP_PHOTO: 'ATP test photo',
  PERFORMANCE_CERTIFICATE: 'Performance certificate',
  EPBG_DOCUMENT: 'ePBG',
  INVOICE_DOCUMENT: 'Invoice',
  CRAC_CERTIFICATE: 'CRAC certificate',
  PAYMENT_DOCUMENT: 'Payment document',
  CORRIGENDUM: 'Corrigendum',
  REPRESENTATION_LETTER: 'Representation letter',
  BUYER_LETTER: 'Letter from the buyer',
};

// Same choices, same order, as BID_DOCUMENT_TITLES in the backend (document-rules.ts)
const BID_TITLES = [
  'Technical bid (BoQ compliance, datasheet)',
  'Experience (supply orders, last 3 years)',
  'Past performance (order + performance certificate)',
  'Bidder turnover (CA certificate, last 3 years)',
  'OEM authorisation / OEM declaration',
  'OEM annual turnover',
  'Make in India Class-1 local content certificate',
  'DPIIT startup recognition',
  'Udyam (MSE) certificate',
  'Land-border country declaration (GFR 144(xi))',
  'No land-border-country components undertaking',
  'Not banned / debarred undertaking',
  'GST, PAN and incorporation certificate',
  'ISO 9001:2015 certificate',
  'Drone type certificate (QCI) and UIN',
  'Warranty undertaking / price break-up',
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
      {!canDownload && !canPreview(doc) && <span className="hint" title="Ask Admin for “Download files”">No preview</span>}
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
        {props.docs.length === 0 && <li style={{ color: 'var(--muted)' }}>{props.empty ?? 'No documents yet'}</li>}
        {props.docs.map((d) => (
          <li key={d.id}>
            <span className="av" style={{ borderRadius: 8 }}>
              {d.mimeType === 'application/pdf' || !d.mimeType ? <IconFileTypePdf className="i" stroke={1.8} /> : <IconPaperclip className="i" stroke={1.8} />}
            </span>
            <div className="grow">
              <b>{d.title ?? DOC_LABEL[d.type]}</b>
              {d.duplicateOf && <span className="pill p-warn" style={{ marginLeft: 8 }}>Same file as {d.duplicateOf}</span>}
              <span>
                {d.fileName}{d.size ? ` · ${kb(d.size)}` : ''}{d.uploadedBy ? ` · ${d.uploadedBy.name}` : ''} · {fmtDateTime(d.uploadedAt)}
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
            ) : !canPreview(d) && <span className="hint" title="Ask Admin for “Download files”">No preview · download not allowed</span>}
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

/** Pick several files, give each a type/title, upload them in one go. */
export function DocUploader(props: {
  tender: { id: string }; type: TenderDocument['type']; onDone: () => void;
  /** Upload somewhere else (order documents: /orders/:id/documents) */
  endpoint?: string;
  /** Short label for the drop box, e.g. "Attach the delivery challan" */
  label?: string;
  /** Extra form fields, e.g. { consignmentId } for a lot's challan */
  fields?: Record<string, string>;
}) {
  const [items, setItems] = useState<{ file: File; title: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isBid = props.type === 'BID_SUBMISSION';

  function add(files: FileList | null) {
    if (!files) return;
    const tooBig = [...files].filter((f) => f.size > MAX_BYTES).map((f) => f.name);
    setError(tooBig.length ? `Larger than 25 MB, not added: ${tooBig.join(', ')}` : '');
    const ok = [...files].filter((f) => f.size <= MAX_BYTES);
    const picked = ok.map((file) => ({ file, title: isBid ? '' : file.name.replace(/\.[^.]+$/, '') })).slice(0, 20);
    // Bid files need a document type first; everything else uploads at once, titled by file name
    if (isBid) setItems((prev) => [...prev, ...picked].slice(0, 20));
    else if (picked.length) void upload(picked, !tooBig.length);
  }

  async function upload(list = items, clearError = true) {
    setBusy(true);
    if (clearError) setError('');
    try {
      const fd = new FormData();
      fd.append('type', props.type);
      fd.append('titlesJson', JSON.stringify(list.map((i) => i.title)));
      Object.entries(props.fields ?? {}).forEach(([k, v]) => fd.append(k, v));
      list.forEach((i) => fd.append('files', i.file));
      await api(props.endpoint ?? `/tenders/${props.tender.id}/documents`, { body: fd });
      setItems([]);
      props.onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const missingTitle = isBid && items.some((i) => !i.title.trim());

  return (
    <div className="uploader">
      <label className="drop">
        <IconUpload className="i" stroke={1.8} />
        {busy && !isBid ? <span><span className="spin" /> Uploading…</span>
          : <span><b>{props.label ?? 'Choose files'}</b> or drop them here · PDF, Word, Excel, JPG, PNG, ZIP · up to 25 MB each</span>}
        <input type="file" multiple accept={ACCEPT} disabled={busy} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </label>

      {items.length > 0 && (
        <div className="tw" style={{ margin: '12px -20px 0' }}>
          <table>
            <thead><tr><th>File</th><th style={{ width: 300 }}>{isBid ? 'Document type' : 'Title'}</th><th style={{ width: 56 }} /></tr></thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={`${it.file.name}-${i}`}>
                  <td className="t" style={{ whiteSpace: 'normal' }}>{it.file.name} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>· {kb(it.file.size)}</span></td>
                  <td>
                    {isBid ? (
                      <TitlePicker value={it.title} onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, title: v } : x)))} />
                    ) : (
                      <input className="cin" aria-label={`Title for ${it.file.name}`} value={it.title}
                        onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                    )}
                  </td>
                  <td>
                    <button type="button" className="btn ghost sm" aria-label={`Don’t upload ${it.file.name}`} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                      <IconX className="i" stroke={1.8} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {error && <div className="alert bad" role="alert" style={{ marginTop: 10 }}>Error: {error}</div>}
      {items.length > 0 && (
        <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          {missingTitle && <span className="hint">Choose a type for every file.</span>}
          <button type="button" className="btn pri" disabled={busy || missingTitle} onClick={() => upload()}>
            {busy ? <span className="spin" /> : <IconUpload className="i" stroke={1.8} />} Upload {items.length} file{items.length === 1 ? '' : 's'}
          </button>
        </div>
      )}
    </div>
  );
}

/** Dropdown of common bid document types, with "Other" for a typed name. */
function TitlePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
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
        <option value="">Choose…</option>
        {BID_TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
        <option value="__other">Other…</option>
      </select>
      {other && <input className="cin" aria-label="Other document type" placeholder="Name" value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}
