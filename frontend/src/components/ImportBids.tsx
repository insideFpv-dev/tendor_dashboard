'use client';

/**
 * Import past bids (brief v2, Part C 18): template → upload → map columns → ready / duplicate / error
 * counts → import. Imported bids are closed records (no tasks, reminders or invites); an import can be
 * undone for 7 days.
 */
import { useEffect, useState } from 'react';
import { api, apiUrl } from '@/lib/api';
import { fmtDateTime } from '@/lib/types';
import { announceSaved, Dialog } from './ui';

interface Field { key: string; label: string; required: boolean }
interface Inspect { header: string[]; sample: string[][]; rowCount: number; suggested: Record<string, number>; fields: Field[] }
interface Preview {
  counts: { ready: number; duplicate: number; error: number };
  rows: { line: number; status: 'ready' | 'duplicate' | 'error'; problems: string[]; bidNo: string; customer: string | null; result: string | null }[];
  missing: { customers: string[]; competitors: string[] };
}
interface Batch { id: string; fileName: string; created: number; skipped: number; errors: number; createdAt: string; undoneAt: string | null; by: string; canUndo: boolean }

function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ImportBids({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<Inspect | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | undefined>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [createMissing, setCreateMissing] = useState(true);
  const [result, setResult] = useState<{ created: number; skipped: number; errors: number; newCustomers: string[]; newCompetitors: string[] } | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const loadBatches = () => api<Batch[]>('/imports').then(setBatches).catch(() => {});
  useEffect(() => { loadBatches(); }, []);

  const form = () => {
    const fd = new FormData();
    fd.append('file', file!);
    fd.append('mapping', JSON.stringify(Object.fromEntries(Object.entries(mapping).filter(([, v]) => v !== undefined))));
    fd.append('createMissing', String(createMissing));
    return fd;
  };
  async function step<T>(name: string, fn: () => Promise<T>) {
    setBusy(name);
    setError('');
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy('');
    }
  }
  async function template() {
    await step('template', async () => {
      const r = await fetch(`${apiUrl()}/api/imports/template`, { credentials: 'include' });
      if (!r.ok) throw new Error('Could not download the template');
      download('past-bids-template.xlsx', await r.blob());
    });
  }
  async function inspect(f: File) {
    setFile(f);
    setInfo(null);
    setPreview(null);
    setResult(null);
    const fd = new FormData();
    fd.append('file', f);
    const r = await step('inspect', () => api<Inspect>('/imports/inspect', { body: fd }));
    if (r) { setInfo(r); setMapping(r.suggested); }
  }
  async function check() {
    const r = await step('preview', () => api<Preview>('/imports/preview', { body: form() }));
    if (r) setPreview(r);
  }
  async function run() {
    const r = await step('run', () => api<NonNullable<typeof result>>('/imports', { body: form() }));
    if (r) {
      setResult(r);
      announceSaved(`${r.created} past bid(s) imported`);
      loadBatches();
      onDone();
    }
  }
  async function undo(b: Batch) {
    if (!window.confirm(`Undo the import "${b.fileName}"? Its ${b.created} bid(s) are removed.`)) return;
    const r = await step('undo', () => api<{ bids: number; customers: number; competitors: number }>(`/imports/${b.id}/undo`, { method: 'POST' }));
    if (r) {
      announceSaved(`Import undone: ${r.bids} bid(s) removed`);
      loadBatches();
      onDone();
    }
  }
  function errorRows() {
    if (!preview) return;
    const bad = preview.rows.filter((r) => r.status !== 'ready');
    const csv = ['Row,Bid No,Status,Problem', ...bad.map((r) => [r.line, r.bidNo, r.status, r.problems.join('; ')].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    download('import-problems.csv', new Blob([csv], { type: 'text/csv' }));
  }

  return (
    <Dialog title="Import Past Bids" onClose={onClose} wide>
      {error && <div className="alert bad" role="alert" style={{ marginBottom: 10 }}>{error}</div>}
      {result ? (
        <>
          <div className="alert good">Imported {result.created} bid(s). {result.skipped ? `${result.skipped} duplicate(s) skipped. ` : ''}{result.errors ? `${result.errors} row(s) with errors left out.` : ''}</div>
          {(result.newCustomers.length > 0 || result.newCompetitors.length > 0) && (
            <div className="alert warn" style={{ marginTop: 8 }}>
              Created for review:{result.newCustomers.length ? ` customers ${result.newCustomers.join(', ')}.` : ''}{result.newCompetitors.length ? ` Competitors ${result.newCompetitors.join(', ')}.` : ''} Check their spelling under Customers and Competitors.
            </div>
          )}
          <div className="row end"><button type="button" className="btn pri" onClick={onClose}>Done</button></div>
        </>
      ) : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>
            Imported bids are closed records for reports and competitor history: no tasks, reminders or invites. Duplicates (same bid no.) are skipped. An import can be undone for 7 days.
          </p>
          <div className="row" style={{ marginBottom: 12 }}>
            <button type="button" className="btn sm" disabled={!!busy} onClick={template}>Download the Excel template</button>
            <input type="file" aria-label="Excel or CSV file" accept=".xlsx,.csv" onChange={(e) => e.target.files?.[0] && inspect(e.target.files[0])} />
            {busy === 'inspect' && <span className="spin" />}
          </div>

          {info && (
            <>
              <h3 className="sub">Columns <span className="hint">· {info.rowCount} row(s) in {file?.name}</span></h3>
              <div className="form">
                {info.fields.map((f) => (
                  <div key={f.key} className="field">
                    <label className={f.required ? 'req' : ''} htmlFor={`map-${f.key}`}>{f.label}</label>
                    <select id={`map-${f.key}`} value={mapping[f.key] ?? ''} onChange={(e) => { setMapping({ ...mapping, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) }); setPreview(null); }}>
                      <option value="">Not in the file</option>
                      {info.header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              <div className="row end"><button type="button" className="btn" disabled={!!busy || mapping.bidNo === undefined || mapping.result === undefined} onClick={check}>{busy === 'preview' && <span className="spin" />} Check rows</button></div>
            </>
          )}

          {preview && (
            <>
              <div className="row" style={{ gap: 8, margin: '12px 0' }}>
                <span className="st st-green">{preview.counts.ready} ready</span>
                <span className="st st-grey">{preview.counts.duplicate} duplicate</span>
                <span className="st st-red">{preview.counts.error} error</span>
                {(preview.counts.duplicate + preview.counts.error) > 0 && <button type="button" className="btn ghost sm" onClick={errorRows}>Download problem rows</button>}
              </div>
              {preview.rows.some((r) => r.status !== 'ready') && (
                <div className="tw" style={{ maxHeight: 200, overflow: 'auto', marginBottom: 10 }}>
                  <table>
                    <thead><tr><th>Row</th><th>Bid No</th><th>Status</th><th>Problem</th></tr></thead>
                    <tbody>{preview.rows.filter((r) => r.status !== 'ready').slice(0, 100).map((r) => (
                      <tr key={r.line}><td>{r.line}</td><td className="mono">{r.bidNo || '—'}</td><td>{r.status}</td><td className="wrap">{r.problems.join('; ')}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {(preview.missing.customers.length > 0 || preview.missing.competitors.length > 0) && (
                <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} />
                  <span>Create the {preview.missing.customers.length} customer(s) and {preview.missing.competitors.length} competitor(s) not in the lists yet
                    <span className="hint" style={{ display: 'block' }}>{[...preview.missing.customers, ...preview.missing.competitors].slice(0, 12).join(', ')}{preview.missing.customers.length + preview.missing.competitors.length > 12 ? '…' : ''}</span></span>
                </label>
              )}
              <div className="row end">
                <button type="button" className="btn" onClick={onClose}>Cancel</button>
                <button type="button" className="btn pri" disabled={!!busy || !preview.counts.ready} onClick={run}>{busy === 'run' && <span className="spin" />} Import {preview.counts.ready} bid(s)</button>
              </div>
            </>
          )}
        </>
      )}

      {batches.length > 0 && (
        <div className="subcard">
          <h3 className="sub">Past imports</h3>
          <ul className="list">
            {batches.map((b) => (
              <li key={b.id}>
                <div className="grow"><b>{b.fileName}</b><span>{b.created} bid(s) · {b.by} · {fmtDateTime(b.createdAt)}{b.undoneAt ? ' · undone' : ''}</span></div>
                {b.canUndo && <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => undo(b)}>Undo</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
