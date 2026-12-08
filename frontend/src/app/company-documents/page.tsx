'use client';

import { IconPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { ListHead, ListView, Who } from '@/components/ListView';
import { Dialog, Field, Footer, announceSaved, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { toIstInput, fromIstInput } from '@/lib/ist';
import { fmtDate } from '@/lib/types';
import { COMPANY_DOC_LABEL, openCompanyDoc, StatusPill, type CompanyDoc, type CompanyDocType } from '@/components/CompanyDocs';

/** Reusable company papers (brief v2, Part C 13; mockup 16). */
export default function CompanyDocumentsPage() {
  const { can } = useAuth();
  const { data, error, reload } = useLoad<CompanyDoc[]>('/company-documents');
  const [edit, setEdit] = useState<CompanyDoc | 'new' | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const sel = data?.find((d) => d.id === selected) ?? null;
  const types = (Object.keys(COMPANY_DOC_LABEL) as CompanyDocType[]).filter((t) => (data ?? []).some((d) => d.type === t));

  return (
    <>
      <ListHead title="Company Documents" sub="Reused across bids · reminder 30 days before expiry">
        {can('company_docs.edit') && <button type="button" className="btn pri" onClick={() => setEdit('new')}><IconPlus className="i" stroke={2} /> Add Document</button>}
      </ListHead>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <ListView<CompanyDoc>
        rows={data}
        rowKey={(d) => d.id}
        onRow={(d) => setSelected(selected === d.id ? null : d.id)}
        selectedKey={selected}
        sections={[
          {
            title: 'Status',
            items: [
              { key: 'all', label: 'All', match: () => true },
              { key: 'valid', label: 'Valid', match: (d) => d.status === 'VALID' || d.status === 'NO_EXPIRY' },
              { key: 'soon', label: 'Expiring in 30 d', match: (d) => d.status === 'EXPIRING' },
              { key: 'expired', label: 'Expired', match: (d) => d.status === 'EXPIRED' },
            ],
          },
          { title: 'Type', items: types.map((t) => ({ key: t, label: COMPANY_DOC_LABEL[t], match: (d: CompanyDoc) => d.type === t })) },
        ]}
        filters={[
          { key: 'doc', label: 'Document', kind: 'text', value: (d) => [d.title, d.number, d.fileName] },
          { key: 'type', label: 'Type', kind: 'select', options: (Object.keys(COMPANY_DOC_LABEL) as CompanyDocType[]).map((t) => ({ value: t, label: COMPANY_DOC_LABEL[t] })), match: (d, v) => d.type === v },
          { key: 'status', label: 'Status', kind: 'select', options: [{ value: 'VALID', label: 'Valid' }, { value: 'EXPIRING', label: 'Expiring' }, { value: 'EXPIRED', label: 'Expired' }, { value: 'NO_EXPIRY', label: 'No expiry' }], match: (d, v) => d.status === v },
        ]}
        sort={{ label: 'Valid until', value: (d) => d.validUntil }}
        columns={[
          { key: 'title', label: 'Document', title: true, render: (d) => d.title },
          { key: 'type', label: 'Type', render: (d) => <span className="st st-grey">{COMPANY_DOC_LABEL[d.type]}</span> },
          { key: 'no', label: 'Number', render: (d) => d.number ?? '—' },
          { key: 'until', label: 'Valid Until', render: (d) => (d.validUntil ? fmtDate(d.validUntil) : '—') },
          { key: 'status', label: 'Status', render: (d) => <StatusPill status={d.status} daysLeft={d.daysLeft} /> },
          { key: 'used', label: 'Used in Bids', num: true, render: (d) => d.usedInBids ?? 0 },
          { key: 'owner', label: 'Owner', render: (d) => <Who name={d.owner?.name} /> },
        ]}
        empty={<><h3>No company documents yet</h3><div>Add Udyam/MSE, DPIIT, Make in India Class-1, ISO, OEM authorisations and turnover statements once; then attach them to any bid.</div></>}
        onClosePanel={() => setSelected(null)}
        backLabel="Company Documents"
        panel={sel && (
          <div className="card">
            <h2>{sel.title}<StatusPill status={sel.status} daysLeft={sel.daysLeft} /></h2>
            <dl className="facts">
              <div><dt>Type</dt><dd>{COMPANY_DOC_LABEL[sel.type]}</dd></div>
              <div><dt>Number</dt><dd>{sel.number ?? '—'}</dd></div>
              <div><dt>Valid until</dt><dd>{sel.validUntil ? fmtDate(sel.validUntil) : 'No expiry'}</dd></div>
              <div><dt>Owner</dt><dd>{sel.owner?.name ?? '—'}</dd></div>
              <div><dt>Used in bids</dt><dd>{sel.usedInBids ?? 0}</dd></div>
              <div><dt>File</dt><dd>{sel.fileName}</dd></div>
            </dl>
            {sel.status === 'EXPIRED' && <div className="alert warn" style={{ marginTop: 12 }}>Expired: it can&apos;t be attached to an application until the renewed document is uploaded.</div>}
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn sm" onClick={() => openCompanyDoc(`/company-documents/${sel.id}/link`)}>Preview</button>
              {can('act_download.view') && <button type="button" className="btn sm" onClick={() => openCompanyDoc(`/company-documents/${sel.id}/link?download=1`)}>Download</button>}
              {can('company_docs.edit') && <button type="button" className="btn sm" onClick={() => setEdit(sel)}>Edit or renew</button>}
              {can('company_docs.edit') && (
                <button type="button" className="btn ghost sm" onClick={async () => {
                  if (!window.confirm(`Delete "${sel.title}"? It is removed from the bids it was attached to.`)) return;
                  await api(`/company-documents/${sel.id}`, { method: 'DELETE' }).catch((e) => window.alert((e as Error).message));
                  setSelected(null); reload();
                }}>Delete</button>
              )}
            </div>
          </div>
        )}
      />

      {edit && <CompanyDocDialog doc={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function CompanyDocDialog({ doc, onClose, onSaved }: { doc: CompanyDoc | null; onClose: () => void; onSaved: () => void }) {
  const people = useEmployees();
  const { user } = useAuth();
  const [f, setF] = useState({
    type: doc?.type ?? 'REGISTRATION', title: doc?.title ?? '', number: doc?.number ?? '', validUntil: toIstInput(doc?.validUntil ?? null, 'date'),
    ownerId: doc?.owner?.id ?? user?.id ?? '',
  });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  async function save() {
    setBusy(true);
    setError('');
    const fd = new FormData();
    fd.append('type', f.type);
    fd.append('title', f.title.trim());
    fd.append('number', f.number.trim());
    if (f.validUntil) fd.append('validUntil', fromIstInput(f.validUntil)!);
    else if (doc?.validUntil) fd.append('clearValidUntil', 'true');
    if (f.ownerId) fd.append('ownerId', f.ownerId);
    if (file) fd.append('file', file);
    try {
      await api(doc ? `/company-documents/${doc.id}` : '/company-documents', { method: doc ? 'PATCH' : 'POST', body: fd });
      announceSaved(doc ? 'Document saved' : 'Document added');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={doc ? 'Edit or Renew Document' : 'Add Company Document'} onClose={onClose}>
      <div className="form">
        <div className="field">
          <label className="req" htmlFor="cd-type">Type</label>
          <select id="cd-type" value={f.type} onChange={(e) => set('type')(e.target.value)}>
            {(Object.keys(COMPANY_DOC_LABEL) as CompanyDocType[]).map((t) => <option key={t} value={t}>{COMPANY_DOC_LABEL[t]}</option>)}
          </select>
        </div>
        <Field label="Document" required value={f.title} onChange={set('title')} maxLength={200} placeholder="e.g. Udyam / MSE certificate" />
        <Field label="Number" value={f.number} onChange={set('number')} maxLength={100} />
        <Field label="Valid until" type="date" value={f.validUntil} onChange={set('validUntil')} hint="Leave empty if it doesn't expire. A reminder goes 30 days before." />
        <div className="field">
          <label htmlFor="cd-owner">Owner</label>
          <select id="cd-owner" value={f.ownerId} onChange={(e) => set('ownerId')(e.target.value)}>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.name})</option>)}
          </select>
        </div>
        <div className="field">
          <label className={doc ? '' : 'req'} htmlFor="cd-file">{doc ? 'Replace the file (renewed document)' : 'File'}</label>
          <input id="cd-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="hint">{doc ? `Now: ${doc.fileName}` : 'PDF, Word, Excel, JPG, PNG or ZIP, up to 25 MB'}</span>
        </div>
      </div>
      <Footer error={error} busy={busy} label={doc ? 'Save' : 'Add document'} disabled={f.title.trim().length < 2 || (!doc && !file)} onClick={save}>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </Footer>
    </Dialog>
  );
}
