'use client';

import { IconArrowLeft, IconFileTypePdf, IconTrophy } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { StagePanel } from '@/components/StagePanels';
import { api } from '@/lib/api';
import {
  fmtDate, fmtDateTime, inr, NEXT_OWNER, STAGE_INDEX, STAGES, STATUS_BADGE, STATUS_LABEL, type Tender,
} from '@/lib/types';

const DOC_LABEL: Record<string, string> = {
  BID_DOCUMENT: 'Bid document',
  TECH_SPEC: 'Technical specification',
  ORDER_DOCUMENT: 'Order document',
  OTHER: 'Other',
};
const DECISION_BADGE: Record<string, string> = { YES: 'bg-green-lt', NO: 'bg-secondary-lt', ON_HOLD: 'bg-yellow-lt' };
const DECISION_LABEL: Record<string, string> = { YES: 'Yes', NO: 'No', ON_HOLD: 'On hold' };

export default function TenderPage() {
  const { id } = useParams<{ id: string }>();
  const [t, setT] = useState<Tender | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    api<Tender>(`/tenders/${id}`).then(setT).catch((e) => setError((e as Error).message));
  }, [id]);
  useEffect(reload, [reload]);

  if (error) {
    return (
      <div className="page-body"><div className="container-xl">
        <div className="alert alert-danger" role="alert">Error: {error}</div>
      </div></div>
    );
  }
  if (!t) {
    return (
      <div className="page-body"><div className="container-xl text-secondary">
        <span className="spinner-border spinner-border-sm me-2" /> Loading tender…
      </div></div>
    );
  }

  const stage = STAGE_INDEX[t.status];
  const margin = t.quotedPrice && t.costPrice ? Number(t.quotedPrice) - Number(t.costPrice) : null;
  const marginPct = margin != null && Number(t.quotedPrice) ? (margin / Number(t.quotedPrice)) * 100 : null;

  return (
    <>
      <div className="page-header d-print-none">
        <div className="container-xl">
          <div className="row g-2 align-items-center">
            <div className="col">
              <Link href="/" className="text-secondary small d-inline-flex align-items-center mb-1">
                <IconArrowLeft size={16} className="me-1" /> All tenders
              </Link>
              <div className="page-pretitle">{t.bidNo}</div>
              <h2 className="page-title">{t.customerName ?? 'Customer not set'}</h2>
            </div>
            <div className="col-auto ms-auto d-flex align-items-center gap-2">
              <span className="text-secondary">Next action: {NEXT_OWNER[t.status]}</span>
              <span className={`badge fs-5 ${STATUS_BADGE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="page-body">
        <div className="container-xl">
          <div className="row row-cards">
            {/* Step tracker */}
            <div className="col-12">
              <div className="card">
                <div className="card-body">
                  <div className="steps steps-counter">
                    {STAGES.map((s, i) => (
                      <span key={s} className={`step-item ${i === stage ? 'active' : ''}`} aria-current={i === stage ? 'step' : undefined}>
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Current stage action (only for users with permission) */}
            <div className="col-12">
              <StagePanel tender={t} onDone={reload} />
            </div>

            <div className="col-lg-7">
              <div className="card">
                <div className="card-header"><h3 className="card-title">Bid details</h3></div>
                <div className="card-body">
                  <div className="datagrid">
                    <Item title="Bid No" value={t.bidNo} />
                    <Item title="Item category" value={t.itemCategory} />
                    <Item title="Quantity" value={t.quantity} />
                    <Item title="Bid release date" value={fmtDate(t.bidReleaseDate)} />
                    <Item title="Bid end date" value={fmtDateTime(t.bidEndDate)} />
                    <Item title="EMD amount" value={inr(t.emdAmount)} />
                    <Item title="ePBG" value={t.epbgPercent ? `${Number(t.epbgPercent)}% for ${t.epbgDuration ?? '—'} months` : '—'} />
                    <Item title="Pre-bid" value={t.prebidDateTime ? `${fmtDateTime(t.prebidDateTime)}` : '—'} />
                    <Item title="Pre-bid venue" value={t.prebidVenue} />
                    <Item title="Customer" value={t.customerName} />
                    <Item title="Address" value={t.customerAddress} />
                  </div>
                </div>
              </div>
            </div>

            <div className="col-lg-5">
              <div className="row row-cards">
                <div className="col-12">
                  <div className="card">
                    <div className="card-header"><h3 className="card-title">Pricing</h3></div>
                    <div className="card-body">
                      <div className="datagrid">
                        <Item title="Quoted price" value={inr(t.quotedPrice)} />
                        <Item title="Cost price (from Tech)" value={inr(t.costPrice)} />
                        <Item
                          title="Margin"
                          value={margin == null ? '—' : (
                            <span className={margin < 0 ? 'text-crimson fw-bold' : 'text-green fw-bold'}>
                              {inr(margin)} ({marginPct!.toFixed(1)}%){margin < 0 ? ', below cost' : ''}
                            </span>
                          )}
                        />
                        <Item title="TEC" value={fmtDateTime(t.tecDateTime)} />
                        {t.order && <Item title="Delivery date" value={fmtDate(t.order.deliveryDate)} />}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="col-12">
                  <div className="card">
                    <div className="card-header"><h3 className="card-title">Documents</h3></div>
                    <div className="list-group list-group-flush">
                      {t.documents.length === 0 && <div className="list-group-item text-secondary">No documents</div>}
                      {t.documents.map((d) => (
                        <div key={d.id} className="list-group-item d-flex align-items-center gap-2">
                          <IconFileTypePdf size={22} className="text-primary" />
                          <div>
                            <div className="fw-bold">{DOC_LABEL[d.type] ?? d.type}</div>
                            <div className="text-secondary small">{d.fileName}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {t.techDecisions.length > 0 && (
              <div className="col-lg-6">
                <div className="card">
                  <div className="card-header"><h3 className="card-title">Tech decisions</h3></div>
                  <div className="list-group list-group-flush">
                    {t.techDecisions.map((d, i) => (
                      <div key={i} className="list-group-item">
                        <div className="d-flex align-items-center gap-2">
                          <span className={`badge ${DECISION_BADGE[d.decision] ?? 'bg-secondary-lt'}`}>{DECISION_LABEL[d.decision] ?? d.decision}</span>
                          <span className="text-secondary small">by {d.decidedBy.name}, {fmtDateTime(d.createdAt)}</span>
                        </div>
                        {d.reason && <div className="mt-1">{d.reason}</div>}
                        {d.reviewOn && <div className="text-secondary small mt-1">Review on {fmtDate(d.reviewOn)}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {t.bidResults.length > 0 && (
              <div className="col-lg-6">
                <div className="card">
                  <div className="card-header"><h3 className="card-title">Result</h3></div>
                  <div className="table-responsive">
                    <table className="table card-table table-vcenter">
                      <thead><tr><th>Rank</th><th>Bidder</th><th className="text-end">Final price</th></tr></thead>
                      <tbody>
                        {t.bidResults.map((b, i) => (
                          <tr key={i} className={b.isOurCompany ? 'fw-bold' : ''}>
                            <td>
                              {b.rank ? `L${b.rank}` : '—'}
                              {b.rank === 1 && <IconTrophy size={16} className="ms-1 text-yellow" aria-label="Lowest price" />}
                            </td>
                            <td>{b.bidderName}{b.isOurCompany && <span className="badge bg-primary-lt ms-2">Us</span>}</td>
                            <td className="text-end">{inr(b.finalPrice)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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

function Item({ title, value }: { title: string; value: React.ReactNode }) {
  return (
    <div className="datagrid-item">
      <div className="datagrid-title">{title}</div>
      <div className="datagrid-content">{value ?? '—'}</div>
    </div>
  );
}
