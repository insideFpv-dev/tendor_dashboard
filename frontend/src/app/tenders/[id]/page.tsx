'use client';

import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { StagePanel } from '@/components/StagePanels';
import { api } from '@/lib/api';
import { STATUS_LABEL, type Tender } from '@/lib/types';

const inr = (v: string | number | null) => (v == null ? '-' : `₹${Number(v).toLocaleString('en-IN')}`);
const dt = (v: string | null) => (v ? new Date(v).toLocaleString('en-IN') : '-');

export default function TenderPage() {
  const { id } = useParams<{ id: string }>();
  const [t, setT] = useState<Tender | null>(null);

  const reload = useCallback(() => {
    api<Tender>(`/tenders/${id}`).then(setT);
  }, [id]);
  useEffect(reload, [reload]);

  if (!t) return <p>Loading…</p>;

  const margin = t.quotedPrice && t.costPrice ? Number(t.quotedPrice) - Number(t.costPrice) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">{t.bidNo}</h1>
        <span className="rounded-full bg-white px-4 py-1.5 font-semibold border">{STATUS_LABEL[t.status]}</span>
      </div>

      {/* The action for the current stage, shown only to users with the right permission */}
      <StagePanel tender={t} onDone={reload} />

      <div className="grid grid-cols-2 gap-6">
        <div className="card">
          <h2 className="mb-3 text-lg font-bold">Bid details</h2>
          <Info label="Customer" value={t.customerName} />
          <Info label="Address" value={t.customerAddress} />
          <Info label="Item category" value={t.itemCategory} />
          <Info label="Quantity" value={t.quantity} />
          <Info label="Bid release / end" value={`${dt(t.bidReleaseDate)} / ${dt(t.bidEndDate)}`} />
          <Info label="EMD" value={inr(t.emdAmount)} />
          <Info label="ePBG" value={t.epbgPercent ? `${t.epbgPercent}% for ${t.epbgDuration} months` : '-'} />
          <Info label="Pre-bid" value={`${dt(t.prebidDateTime)}, ${t.prebidVenue ?? '-'}`} />
        </div>

        <div className="card">
          <h2 className="mb-3 text-lg font-bold">Pricing</h2>
          <Info label="Quoted price" value={inr(t.quotedPrice)} />
          <Info label="Cost price" value={inr(t.costPrice)} />
          <Info label="Margin" value={margin == null ? '-' : `${inr(margin)} (${((margin / Number(t.quotedPrice)) * 100).toFixed(1)}%)`} />
          <Info label="TEC" value={dt(t.tecDateTime)} />
          {t.order && <Info label="Delivery date" value={new Date(t.order.deliveryDate).toLocaleDateString('en-IN')} />}

          <h2 className="mb-3 mt-6 text-lg font-bold">Documents</h2>
          {t.documents.map((d) => (
            <p key={d.id}>{d.type.replace('_', ' ')}: {d.fileName}</p>
          ))}
        </div>
      </div>

      {t.techDecisions.length > 0 && (
        <div className="card">
          <h2 className="mb-3 text-lg font-bold">Tech decisions</h2>
          {t.techDecisions.map((d, i) => (
            <p key={i}>
              <b>{d.decision}</b> by {d.decidedBy.name} on {dt(d.createdAt)}
              {d.reason && ` — ${d.reason}`}
              {d.reviewOn && ` (review on ${new Date(d.reviewOn).toLocaleDateString('en-IN')})`}
            </p>
          ))}
        </div>
      )}

      {t.bidResults.length > 0 && (
        <div className="card">
          <h2 className="mb-3 text-lg font-bold">Result</h2>
          {t.bidResults.map((b, i) => (
            <p key={i} className={b.isOurCompany ? 'font-bold' : ''}>
              {b.rank ? `L${b.rank}` : '-'} · {b.bidderName} · {inr(b.finalPrice)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <p className="flex justify-between border-b py-1.5">
      <span className="text-gray-600">{label}</span>
      <span className="font-semibold">{value ?? '-'}</span>
    </p>
  );
}
