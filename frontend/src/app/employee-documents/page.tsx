'use client';

import { IconPlus } from '@tabler/icons-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ListHead, ListView, Who } from '@/components/ListView';
import { Dialog, Field, Footer, announceSaved, useEmployees, useLoad } from '@/components/ui';
import { api, apiUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fromIstInput } from '@/lib/ist';
import { fmtDate, fmtDateTime } from '@/lib/types';

type EType = 'AADHAAR' | 'COMPANY_ID' | 'POLICE_VERIFICATION';
const TYPE_LABEL: Record<EType, string> = { AADHAAR: 'Aadhaar card', COMPANY_ID: 'Company ID card', POLICE_VERIFICATION: 'Police verification' };
interface Row {
  id: string; userId: string; type: EType; maskedNumber: string | null; validUntil: string | null; fileName: string | null; mimeType?: string | null; missing: boolean;
  employee: { id: string; name: string; department: string }; entryPasses: number;
  status: 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NO_EXPIRY' | 'MISSING'; daysLeft: number | null; createdAt?: string;
}
interface LogRow { id: string; action: string; actor: string; employee: string; detail: string | null; at: string }

function Status({ r }: { r: Row }) {
  const [label, cls] = {
    VALID: ['Valid', 'st-green'], NO_EXPIRY: ['On file', 'st-green'], EXPIRING: [`${r.daysLeft} d left`, 'st-orange'], EXPIRED: ['Expired', 'st-red'], MISSING: ['Missing', 'st-red'],
  }[r.status];
  return <span className={`st ${cls}`}>{label}</span>;
}

export default function EmployeeDocumentsPage() {
  return <Suspense><EmployeeDocuments /></Suspense>;
}

/** Employee IDs for gate passes: HR and Admin only; Aadhaar masked; files encrypted; every access logged (mockup 17). */
function EmployeeDocuments() {
  const { can } = useAuth();
  const params = useSearchParams();
  const { data, error, reload } = useLoad<Row[]>('/employee-documents');
  const [adding, setAdding] = useState<string | null>(params.get('user') ? params.get('user') : null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const sel = data?.find((r) => r.id === selected) ?? null;
  const depts = [...new Set((data ?? []).map((r) => r.employee.department))].sort();
  const onFile = (r: Row) => r.status === 'VALID' || r.status === 'NO_EXPIRY';

  async function remove(r: Row) {
    if (!window.confirm(`Delete ${TYPE_LABEL[r.type]} of ${r.employee.name}? This is logged.`)) return;
    await api(`/employee-documents/${r.id}`, { method: 'DELETE' }).catch((e) => window.alert((e as Error).message));
    setSelected(null);
    reload();
  }
  const fileUrl = (r: Row, download: boolean) => `${apiUrl()}/api/employee-documents/${r.id}/file${download ? '?download=1' : ''}`;
  const open = (r: Row, download: boolean) => window.open(fileUrl(r, download), '_blank', 'noopener');
  const [preview, setPreview] = useState<string | null>(null); // shown only when asked: each view is logged

  return (
    <>
      <ListHead title="Employee Documents" sub="HR and Admin only · Aadhaar stored masked">
        <button type="button" className="btn" aria-pressed={showLog} onClick={() => setShowLog(!showLog)}>Access log</button>
        {can('employee_docs.edit') && <button type="button" className="btn pri" onClick={() => setAdding('')}><IconPlus className="i" stroke={2} /> Add Document</button>}
      </ListHead>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <ListView<Row>
        rows={data}
        rowKey={(r) => r.id}
        onRow={(r) => (r.missing ? can('employee_docs.edit') && setAdding(r.userId) : setSelected(selected === r.id ? null : r.id))}
        selectedKey={selected}
        cards={[
          { key: 'ok', label: 'On File', match: onFile, note: 'Valid IDs' },
          { key: 'soon', label: 'Expiring in 30 Days', match: (r) => r.status === 'EXPIRING', tone: 'warn', note: 'Renew soon' },
          { key: 'gone', label: 'Expired or Missing', match: (r) => r.status === 'EXPIRED' || r.status === 'MISSING', tone: 'bad', note: 'Needed for entry passes' },
        ]}
        filters={[
          { key: 'emp', label: 'Employee', kind: 'text', value: (r) => [r.employee.name] },
          { key: 'type', label: 'Document', kind: 'select', options: (Object.keys(TYPE_LABEL) as EType[]).map((t) => ({ value: t, label: TYPE_LABEL[t] })), match: (r, v) => r.type === v },
          { key: 'dept', label: 'Department', kind: 'select', options: depts.map((d) => ({ value: d, label: d })), match: (r, v) => r.employee.department === v },
          { key: 'status', label: 'Status', kind: 'select', options: [{ value: 'ok', label: 'On file / valid' }, { value: 'EXPIRING', label: 'Expiring' }, { value: 'EXPIRED', label: 'Expired' }, { value: 'MISSING', label: 'Missing' }], match: (r, v) => (v === 'ok' ? onFile(r) : r.status === v) },
        ]}
        sort={{ label: 'Status', value: (r) => ({ MISSING: 0, EXPIRED: 1, EXPIRING: 2, VALID: 3, NO_EXPIRY: 3 })[r.status] }}
        columns={[
          { key: 'emp', label: 'Employee', render: (r) => <Who name={r.employee.name} /> },
          { key: 'dept', label: 'Dept.', render: (r) => r.employee.department },
          { key: 'doc', label: 'Document', title: true, render: (r) => TYPE_LABEL[r.type] },
          { key: 'no', label: 'Number', render: (r) => (r.maskedNumber ? <span className="mono">{r.maskedNumber}</span> : '—') },
          { key: 'until', label: 'Valid Until', render: (r) => (r.validUntil ? fmtDate(r.validUntil) : '—') },
          { key: 'status', label: 'Status', render: (r) => <Status r={r} /> },
          { key: 'passes', label: 'Entry Passes', num: true, render: (r) => (r.missing ? '—' : r.entryPasses) },
        ]}
        note="Missing rows are people without an Aadhaar card on file: click one to add it. Every view, download and send is logged."
        empty={<><h3>No employee documents yet</h3><div>Add Aadhaar cards, company ID cards and police verifications for people who attend TECs and ATPs.</div></>}
        panel={sel && (
          <div className="card">
            <h2>{TYPE_LABEL[sel.type]} · {sel.employee.name}<Status r={sel} /></h2>
            <dl className="facts">
              <div><dt>Number</dt><dd className="mono">{sel.maskedNumber ?? '—'}</dd></div>
              <div><dt>Valid until</dt><dd>{sel.validUntil ? fmtDate(sel.validUntil) : '—'}</dd></div>
              <div><dt>Department</dt><dd>{sel.employee.department}</dd></div>
              <div><dt>Sent for entry passes</dt><dd>{sel.entryPasses}</dd></div>
              <div><dt>File</dt><dd>{sel.fileName}</dd></div>
              {sel.createdAt && <div><dt>Added</dt><dd>{fmtDate(sel.createdAt)}</dd></div>}
            </dl>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn sm" aria-pressed={preview === sel.id} onClick={() => setPreview(preview === sel.id ? null : sel.id)}>{preview === sel.id ? 'Hide' : 'View'}</button>
              <button type="button" className="btn ghost sm" onClick={() => open(sel, false)}>Open in New Tab</button>
              {can('act_download.view') && <button type="button" className="btn sm" onClick={() => open(sel, true)}>Download</button>}
              {can('employee_docs.edit') && <button type="button" className="btn ghost sm" onClick={() => remove(sel)}>Delete</button>}
            </div>
            {preview === sel.id && (
              <div className="emp-preview">
                {sel.mimeType?.startsWith('image/')
                  ? <img src={fileUrl(sel, false)} alt={`${TYPE_LABEL[sel.type]} of ${sel.employee.name}`} />
                  : <iframe src={can('act_download.view') ? fileUrl(sel, false) : `${fileUrl(sel, false)}#toolbar=0&navpanes=0`} title={`${TYPE_LABEL[sel.type]} of ${sel.employee.name}`} />}
              </div>
            )}
          </div>
        )}
        onClosePanel={() => { setSelected(null); setPreview(null); }}
        backLabel="Employee documents"
        below={(
          <>
            {showLog && <AccessLog />}
          </>
        )}
      />

      {adding !== null && can('employee_docs.edit') && (
        <AddDialog userId={adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); reload(); }} />
      )}
    </>
  );
}

const ACTION: Record<string, string> = { UPLOAD: 'uploaded', VIEW: 'viewed', DOWNLOAD: 'downloaded', SEND: 'sent', DELETE: 'deleted' };

function AccessLog() {
  const { data, error } = useLoad<LogRow[]>('/employee-documents/log');
  return (
    <div className="card">
      <h2>Access Log <small>Last 200 entries</small></h2>
      {error && <div className="alert bad">{error}</div>}
      {data && !data.length && <p className="muted" style={{ margin: 0 }}>Nothing yet.</p>}
      <ul className="act">
        {(data ?? []).map((l) => (
          <li key={l.id}><b>{l.actor}</b> {ACTION[l.action] ?? l.action.toLowerCase()} {l.action === 'UPLOAD' || l.action === 'DELETE' ? (l.detail ?? 'a document') : 'the ID'} of <b>{l.employee}</b>
            {l.action === 'SEND' && l.detail ? ` ${l.detail}` : ''} · <span className="muted">{fmtDateTime(l.at)}</span></li>
        ))}
      </ul>
    </div>
  );
}

function AddDialog({ userId, onClose, onSaved }: { userId: string; onClose: () => void; onSaved: () => void }) {
  const people = useEmployees();
  const [f, setF] = useState({ userId, type: 'AADHAAR' as EType, number: '', validUntil: '' });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const digits = f.number.replace(/[\s-]/g, '');
  const aadhaarErr = f.type === 'AADHAAR' && f.number && !/^[2-9]\d{11}$/.test(digits) ? '12 digits, not starting with 0 or 1' : '';
  async function save() {
    setBusy(true);
    setError('');
    const fd = new FormData();
    fd.append('userId', f.userId);
    fd.append('type', f.type);
    if (f.number.trim()) fd.append('number', f.number.trim());
    if (f.validUntil) fd.append('validUntil', fromIstInput(f.validUntil)!);
    fd.append('file', file!);
    try {
      await api('/employee-documents', { body: fd });
      announceSaved('Document added');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Add Employee Document" onClose={onClose}>
      <div className="form">
        <div className="field">
          <label className="req" htmlFor="ed-user">Employee</label>
          <select id="ed-user" value={f.userId} onChange={(e) => set('userId')(e.target.value)}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.name})</option>)}
          </select>
        </div>
        <div className="field">
          <label className="req" htmlFor="ed-type">Document</label>
          <select id="ed-type" value={f.type} onChange={(e) => set('type')(e.target.value)}>
            {(Object.keys(TYPE_LABEL) as EType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </div>
        <Field label={f.type === 'AADHAAR' ? 'Aadhaar number' : f.type === 'COMPANY_ID' ? 'ID number' : 'Reference number'} required={f.type === 'AADHAAR'}
          value={f.number} onChange={set('number')} maxLength={f.type === 'AADHAAR' ? 14 : 60} inputMode={f.type === 'AADHAAR' ? 'numeric' : 'text'}
          error={aadhaarErr} hint={f.type === 'AADHAAR' ? 'Only the last 4 digits are kept (XXXX XXXX 1234). The full number is never stored.' : undefined} />
        <Field label="Valid until" type="date" value={f.validUntil} onChange={set('validUntil')} hint={f.type === 'AADHAAR' ? 'Usually empty for Aadhaar' : 'A reminder goes 30 days before'} />
        <div className="field full">
          <label className="req" htmlFor="ed-file">File</label>
          <input id="ed-file" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="hint">PDF, JPG or PNG. It is encrypted before it is stored.</span>
        </div>
      </div>
      <Footer error={error} busy={busy} label="Add document" disabled={!f.userId || !file || (f.type === 'AADHAAR' && (!f.number || !!aadhaarErr))} onClick={save}>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </Footer>
    </Dialog>
  );
}
