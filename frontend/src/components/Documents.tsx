'use client';

import { IconExternalLink, IconFileTypePdf, IconPaperclip, IconTrash, IconUpload, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { fmtDateTime, type Tender, type TenderDocument } from '@/lib/types';

export const DOC_LABEL: Record<TenderDocument['type'], string> = {
  BID_DOCUMENT: 'Bid document',
  TECH_SPEC: 'Technical specification',
  BID_SUBMISSION: 'Bid document (submission)',
  TEC_DOCUMENT: 'TEC document',
  ORDER_DOCUMENT: 'Order document',
  OTHER: 'Other',
};

// Same choices as the backend (document-rules.ts)
const BID_TITLES = [
  'Technical bid',
  'Financial bid / BOQ',
  'EMD / bid security',
  'OEM authorisation',
  'Certificates (ISO, GST, PAN, MSME)',
  'Past performance / work orders',
  'Undertakings / declarations',
];
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.zip';
const MAX_BYTES = 25 * 1024 * 1024;

const kb = (n: number | null) =>
  n == null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Opens a document through a 5-minute link from the server. */
async function openDoc(tenderId: string, docId: string) {
  const win = window.open('', '_blank'); // open now so the browser doesn't block it as a popup
  try {
    const { url } = await api<{ url: string }>(`/tenders/${tenderId}/documents/${docId}/link`);
    if (win) win.location.href = url;
    else window.location.href = url;
  } catch (e) {
    win?.close();
    throw e;
  }
}

/** List of documents with Open (and Remove when allowed). */
export function DocList(props: { tender: Tender; docs: TenderDocument[]; canRemove?: boolean; onChanged?: () => void; empty?: string }) {
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  async function remove(d: TenderDocument) {
    setBusyId(d.id);
    setError('');
    try {
      await api(`/tenders/${props.tender.id}/documents/${d.id}`, { method: 'DELETE' });
      props.onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function open(d: TenderDocument) {
    setError('');
    try {
      await openDoc(props.tender.id, d.id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      {error && <div className="alert bad" role="alert" style={{ marginBottom: 10 }}>Error: {error}</div>}
      <ul className="list">
        {props.docs.length === 0 && <li style={{ color: 'var(--muted)' }}>{props.empty ?? 'No documents yet'}</li>}
        {props.docs.map((d) => (
          <li key={d.id}>
            <span className="av" style={{ borderRadius: 8 }}>
              {d.mimeType === 'application/pdf' || !d.mimeType ? <IconFileTypePdf className="i" stroke={1.8} /> : <IconPaperclip className="i" stroke={1.8} />}
            </span>
            <div className="grow">
              <b>{d.title ?? DOC_LABEL[d.type]}</b>
              <span>
                {d.fileName}{d.size ? ` · ${kb(d.size)}` : ''}{d.uploadedBy ? ` · ${d.uploadedBy.name}` : ''} · {fmtDateTime(d.uploadedAt)}
              </span>
            </div>
            <button type="button" className="btn sm" onClick={() => open(d)} aria-label={`Open ${d.title ?? d.fileName}`}>
              <IconExternalLink className="i" stroke={1.8} /> Open
            </button>
            {props.canRemove && (d.type === 'BID_SUBMISSION' || d.type === 'TEC_DOCUMENT') && (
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
export function DocUploader(props: { tender: Tender; type: 'BID_SUBMISSION' | 'TEC_DOCUMENT'; onDone: () => void }) {
  const [items, setItems] = useState<{ file: File; title: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isBid = props.type === 'BID_SUBMISSION';

  function add(files: FileList | null) {
    if (!files) return;
    const tooBig = [...files].filter((f) => f.size > MAX_BYTES).map((f) => f.name);
    setError(tooBig.length ? `Larger than 25 MB, not added: ${tooBig.join(', ')}` : '');
    const ok = [...files].filter((f) => f.size <= MAX_BYTES);
    setItems((prev) => [...prev, ...ok.map((file) => ({ file, title: isBid ? '' : file.name.replace(/\.[^.]+$/, '') }))].slice(0, 20));
  }

  async function upload() {
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('type', props.type);
      fd.append('titlesJson', JSON.stringify(items.map((i) => i.title)));
      items.forEach((i) => fd.append('files', i.file));
      await api(`/tenders/${props.tender.id}/documents`, { body: fd });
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
        <span><b>Choose files</b> or drop them here · PDF, Word, Excel, JPG, PNG, ZIP · up to 25 MB each, 20 at a time</span>
        <input type="file" multiple accept={ACCEPT} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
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
          <button type="button" className="btn pri" disabled={busy || missingTitle} onClick={upload}>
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
