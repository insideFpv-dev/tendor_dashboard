'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';

// Stage 1 · Sales: upload two PDFs → review extracted fields → send to Tech
const FIELDS: { key: string; label: string; type: 'text' | 'number' | 'date' | 'datetime-local' }[] = [
  { key: 'bidNo', label: 'Bid No', type: 'text' },
  { key: 'bidReleaseDate', label: 'Bid release date', type: 'date' },
  { key: 'bidEndDate', label: 'Bid end date', type: 'datetime-local' },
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
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">New tender</h1>

      {!tenderId ? (
        <div className="card space-y-4">
          <div>
            <label className="label">Bid document (PDF)</label>
            <input type="file" accept="application/pdf" onChange={(e) => setBidDoc(e.target.files?.[0] ?? null)} />
          </div>
          <div>
            <label className="label">Technical specification (PDF)</label>
            <input type="file" accept="application/pdf" onChange={(e) => setTechSpec(e.target.files?.[0] ?? null)} />
          </div>
          <button className="btn" disabled={!bidDoc || !techSpec || busy} onClick={upload}>
            {busy ? 'Reading bid document…' : 'Upload and read'}
          </button>
        </div>
      ) : (
        <div className="card space-y-4">
          <p className="text-gray-700">Check the details read from the bid document. Fields that could not be read are highlighted.</p>
          <div className="grid grid-cols-2 gap-4">
            {FIELDS.map((f) => (
              <div key={f.key}>
                <label className="label">{f.label}</label>
                <input
                  className={`input ${missing.includes(f.key) ? 'border-brand bg-brand-tint' : ''}`}
                  type={f.type}
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                />
              </div>
            ))}
          </div>
          <button className="btn" disabled={busy} onClick={sendToTech}>Save and send to Tech</button>
        </div>
      )}
      {error && <p className="font-semibold text-brand-text">Error: {error}</p>}
    </div>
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
