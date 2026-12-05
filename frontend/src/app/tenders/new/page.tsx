'use client';

import { IconFileText, IconSend, IconUpload } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';

// Stage 1 · Sales: upload two PDFs → review extracted fields → send to Tech
const FIELDS: { key: string; label: string; type: 'text' | 'number' | 'date' | 'datetime-local' }[] = [
  { key: 'bidNo', label: 'Bid No', type: 'text' },
  { key: 'bidReleaseDate', label: 'Bid release date', type: 'date' },
  { key: 'bidEndDate', label: 'Bid end date and time', type: 'datetime-local' },
  { key: 'quantity', label: 'Quantity', type: 'number' },
  { key: 'itemCategory', label: 'Item category', type: 'text' },
  { key: 'emdAmount', label: 'EMD amount (₹)', type: 'number' },
  { key: 'epbgPercent', label: 'ePBG %', type: 'number' },
  { key: 'epbgDuration', label: 'ePBG duration (months)', type: 'number' },
  { key: 'customerName', label: 'Customer name', type: 'text' },
  { key: 'customerAddress', label: 'Customer address', type: 'text' },
  { key: 'prebidDateTime', label: 'Pre-bid date and time', type: 'datetime-local' },
  { key: 'prebidVenue', label: 'Pre-bid venue', type: 'text' },
];
const REQUIRED = ['bidNo', 'bidEndDate'];

type Values = Record<string, string>;

export default function NewTender() {
  const router = useRouter();
  const [bidDoc, setBidDoc] = useState<File | null>(null);
  const [techSpec, setTechSpec] = useState<File | null>(null);
  const [tenderId, setTenderId] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload() {
    if (!bidDoc || !techSpec) return;
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('bidDocument', bidDoc);
      fd.append('techSpec', techSpec);
      const res = await api<{ tender: Record<string, unknown>; missing: string[] }>('/tenders', { body: fd });
      setTenderId(res.tender.id as string);
      setMissing(res.missing);
      setValues(toFormValues(res.tender));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sendToTech() {
    if (!tenderId) return;
    setBusy(true);
    setError('');
    try {
      await api(`/tenders/${tenderId}`, { method: 'PATCH', body: fromFormValues(values) });
      await api(`/tenders/${tenderId}/send-to-tech`, { method: 'POST' });
      router.push(`/tenders/${tenderId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-header d-print-none">
        <div className="container-xl">
          <div className="page-pretitle">Stage 1 · Sales</div>
          <h2 className="page-title">New tender</h2>
        </div>
      </div>

      <div className="page-body">
        <div className="container-xl">
          <div className="row row-cards">
            {error && (
              <div className="col-12">
                <div className="alert alert-danger" role="alert">Error: {error}</div>
              </div>
            )}

            <div className="col-12">
              <div className="card">
                <div className="card-status-top bg-primary" />
                <div className="card-header">
                  <h3 className="card-title">1. Upload the bid</h3>
                </div>
                <div className="card-body">
                  <div className="row g-3">
                    <div className="col-md-6">
                      <label className="form-label required" htmlFor="bidDoc">Bid document (PDF)</label>
                      <input id="bidDoc" type="file" accept="application/pdf" className="form-control"
                        disabled={!!tenderId} onChange={(e) => setBidDoc(e.target.files?.[0] ?? null)} />
                      <small className="form-hint">The system reads the bid details from this file.</small>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label required" htmlFor="techSpec">Technical specification (PDF)</label>
                      <input id="techSpec" type="file" accept="application/pdf" className="form-control"
                        disabled={!!tenderId} onChange={(e) => setTechSpec(e.target.files?.[0] ?? null)} />
                      <small className="form-hint">Sent to Tech for their review.</small>
                    </div>
                  </div>
                </div>
                {!tenderId && (
                  <div className="card-footer text-end">
                    <button className="btn btn-primary" disabled={!bidDoc || !techSpec || busy} onClick={upload}>
                      {busy ? <span className="spinner-border spinner-border-sm me-2" /> : <IconUpload size={18} className="me-2" />}
                      {busy ? 'Reading bid document…' : 'Upload and read'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {tenderId && (
              <div className="col-12">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title"><IconFileText size={20} className="me-2" />2. Check the details read from the bid</h3>
                      <div className="card-subtitle">
                        {missing.length
                          ? `${missing.length} field${missing.length === 1 ? '' : 's'} could not be read and ${missing.length === 1 ? 'is' : 'are'} marked. Fill ${missing.length === 1 ? 'it' : 'them'} in and correct anything wrong.`
                          : 'Every field was read. Correct anything wrong before sending.'}
                      </div>
                    </div>
                  </div>
                  <div className="card-body">
                    <div className="row g-3">
                      {FIELDS.map((f) => {
                        const invalid = missing.includes(f.key) && !values[f.key];
                        return (
                          <div key={f.key} className="col-md-6 col-lg-4">
                            <label className={`form-label ${REQUIRED.includes(f.key) ? 'required' : ''}`} htmlFor={f.key}>{f.label}</label>
                            <input
                              id={f.key}
                              className={`form-control ${invalid ? 'is-invalid' : ''}`}
                              type={f.type}
                              value={values[f.key] ?? ''}
                              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                            />
                            {invalid && <div className="invalid-feedback">Not found in the PDF. Please fill this in.</div>}
                          </div>
                        );
                      })}
                    </div>
                    <div className="form-hint mt-3">
                      Customer name and address come from the Beneficiary: text before the first comma is the name, the rest is the address.
                    </div>
                  </div>
                  <div className="card-footer d-flex flex-wrap align-items-center gap-2">
                    <span className="text-secondary">Notifies Tech (popup) and Admin.</span>
                    <button className="btn btn-primary ms-auto" disabled={busy || !values.bidNo || !values.bidEndDate} onClick={sendToTech}>
                      <IconSend size={18} className="me-2" /> Save and send to Tech
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// ── form value conversion ──
function toFormValues(t: Record<string, unknown>): Values {
  const v: Values = {};
  for (const f of FIELDS) {
    const raw = t[f.key];
    if (raw == null) continue;
    if (f.type === 'date') v[f.key] = String(raw).slice(0, 10);
    else if (f.type === 'datetime-local') v[f.key] = String(raw).slice(0, 16);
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
    else if (f.type === 'date' || f.type === 'datetime-local') out[f.key] = new Date(raw).toISOString();
    else out[f.key] = raw;
  }
  return out;
}
