'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DocList, DocUploader } from '@/components/Documents';
import { hasActionPanel, StagePanel } from '@/components/StagePanels';
import { StepSummary } from '@/components/StepSummary';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  fmtDate, fmtDateTime, inr, NEXT_OWNER, OUTCOME_TONE, STAGE_INDEX, STAGES, STATUS_BADGE, STATUS_LABEL,
  type Employee, type Tender, type TenderDocument, type TenderStatus,
} from '@/lib/types';

// Documents on the tender page, grouped by where they come from.
// Bid and TEC documents can also be added here after their own stage screen has moved on.
const BID_STAGES: TenderStatus[] = ['BID_PREPARATION', 'QUOTATION', 'COSTING', 'TEAM_ASSIGNMENT', 'TEC', 'TEC_OUTCOME', 'RESULT_AWAITED'];
const DOC_GROUPS: {
  title: string;
  types: TenderDocument['type'][];
  // panelStatuses: where the step form already has its own uploader, so it isn't repeated here
  upload?: { type: 'BID_SUBMISSION' | 'TEC_DOCUMENT'; edit: string; statuses: TenderStatus[]; panelStatuses: TenderStatus[] };
}[] = [
  { title: 'From the bid upload', types: ['BID_DOCUMENT', 'TECH_SPEC', 'OTHER'] },
  { title: 'Bid documents', types: ['BID_SUBMISSION'], upload: { type: 'BID_SUBMISSION', edit: 'bid_prep.edit', statuses: BID_STAGES, panelStatuses: ['BID_PREPARATION'] } },
  { title: 'TEC documents', types: ['TEC_DOCUMENT'], upload: { type: 'TEC_DOCUMENT', edit: 'tec.edit', statuses: ['TEC', 'TEC_OUTCOME', 'RESULT_AWAITED'], panelStatuses: ['TEC', 'TEC_OUTCOME'] } },
  { title: 'Order', types: ['ORDER_DOCUMENT'] },
];
const DECISION: Record<string, { label: string; pill: string }> = {
  YES: { label: 'Yes', pill: 'pill p-good' },
  NO: { label: 'No', pill: 'pill p-mute' },
  ON_HOLD: { label: 'On hold', pill: 'pill p-warn' },
};

export default function TenderPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [t, setT] = useState<Tender | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'decisions' | 'result'>('decisions');
  const [viewStep, setViewStep] = useState<number | null>(null); // a finished step opened from the tracker

  const reload = useCallback(() => {
    api<Tender>(`/tenders/${id}`).then(setT).catch((e) => setError((e as Error).message));
  }, [id]);
  useEffect(reload, [reload]);
  useEffect(() => setViewStep(null), [t?.status]); // back to the action form when the tender moves on

  if (error) return <div className="alert bad" role="alert">Error: {error}</div>;
  if (!t) return <div style={{ color: 'var(--muted)' }}><span className="spin" /> Loading tender…</div>;

  const stage = STAGE_INDEX[t.status];
  const fullBid = can('bid_upload.view'); // without it: bid no, item category, quantity and the tech spec only
  const finished = t.status === 'ORDER_RECEIVED';
  const margin = t.quotedPrice && t.costPrice ? Number(t.quotedPrice) - Number(t.costPrice) : null;
  const marginPct = margin != null && Number(t.quotedPrice) ? (margin / Number(t.quotedPrice)) * 100 : null;
  const tabs = [
    { id: 'decisions' as const, label: `Tech decisions (${t.techDecisions.length})` },
    { id: 'result' as const, label: `Competitors and result (${t.bidResults.length})` },
  ];

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/">Tenders</Link> / <span className="mono">{t.bidNo}</span></div>
          <h1>
            {fullBid ? (t.customerName ?? 'Customer not set') : (t.itemCategory ?? 'Item not set')}{' '}
            <span className={STATUS_BADGE[t.status]} style={{ verticalAlign: 'middle', fontSize: 13 }}>{STATUS_LABEL[t.status]}</span>
          </h1>
          <p>{fullBid ? `${t.itemCategory ?? 'Item not set'} · ` : ''}Qty {t.quantity ?? '—'} · Owner: {t.owner?.name ?? '—'} · Next action: {NEXT_OWNER[t.status]}</p>
        </div>
        <OwnerControl tender={t} onDone={reload} />
      </div>

      <div className="card">
        <OutcomeBanner tender={t} />
        <ol className={`steps ${OUTCOME_TONE[t.status] ?? ''}`} aria-label="Tender stages">
          {STAGES.map((s, i) => {
            // Finished steps open read-only; so does the last step of a closed tender (Not bidding, Lost…)
            const viewable = i < stage || finished || (i === stage && !hasActionPanel(t.status));
            const cls = [i < stage || finished ? 'done' : i === stage ? 'cur' : '', viewStep === i ? 'open' : ''].join(' ').trim();
            return (
              <li key={s} className={cls} aria-current={i === stage ? 'step' : undefined}>
                {viewable ? (
                  <button type="button" className="step-btn" aria-pressed={viewStep === i}
                    onClick={() => setViewStep(viewStep === i ? null : i)} title={`View ${s}`}>
                    {s}
                  </button>
                ) : s}
              </li>
            );
          })}
        </ol>
        <p style={{ margin: "10px 0 0", textAlign: "center", color: "var(--muted)", fontSize: 12 }}>Click a finished step to see what was entered.</p>
      </div>

      {viewStep != null ? (
        <>
          <StepSummary tender={t} step={viewStep} />
          {hasActionPanel(t.status) && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn" onClick={() => setViewStep(null)}>Back to the current step</button>
            </div>
          )}
        </>
      ) : (
        <StagePanel tender={t} onDone={reload} />
      )}

      <div className="g g21">
        <div className="g">
          <div className="card">
            <h2>Bid details</h2>
            <dl className="facts">
              <Fact t="Bid No" v={<span className="mono">{t.bidNo}</span>} />
              <Fact t="Item category" v={t.itemCategory} />
              <Fact t="Quantity" v={t.quantity} />
              {fullBid && (
                <>
                  <Fact t="Bid release date" v={fmtDate(t.bidReleaseDate)} />
                  <Fact t="Bid end date" v={fmtDateTime(t.bidEndDate)} />
                  <Fact t="EMD amount" v={inr(t.emdAmount)} />
                  <Fact t="ePBG" v={t.epbgPercent ? `${Number(t.epbgPercent)}% for ${t.epbgDuration ?? '—'} months` : '—'} />
                  <Fact t="Pre-bid" v={fmtDateTime(t.prebidDateTime)} />
                  <Fact t="Pre-bid venue" v={t.prebidVenue} />
                  <Fact t="Customer" v={t.customerName} />
                  <Fact t="Address" v={t.customerAddress} />
                </>
              )}
            </dl>
          </div>

          <div className="card">
            <div className="tabs" role="tablist">
              {tabs.map((x) => (
                <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)}>{x.label}</button>
              ))}
            </div>
            {tab === 'decisions' && (
              t.techDecisions.length === 0 ? <p style={{ color: 'var(--muted)', margin: 0 }}>Tech hasn’t decided yet.</p> : (
                <ul className="tl">
                  {t.techDecisions.map((d, i) => (
                    <li key={i}>
                      <b><span className={DECISION[d.decision]?.pill ?? 'pill p-mute'}>{DECISION[d.decision]?.label ?? d.decision}</span></b>
                      {d.reason && <div style={{ marginTop: 4 }}>{d.reason}</div>}
                      <span>
                        {d.decidedBy.name}, {fmtDateTime(d.createdAt)}
                        {d.reviewOn ? ` · review on ${fmtDate(d.reviewOn)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            )}
            {tab === 'result' && (
              t.bidResults.length === 0 ? <p style={{ color: 'var(--muted)', margin: 0 }}>Nothing recorded yet. Competitors are added at the TEC.</p> : (
                <div className="tw">
                  <table>
                    <thead><tr><th>Rank</th><th>Bidder</th><th>Qualified at TEC</th><th className="num">Final price</th></tr></thead>
                    <tbody>
                      {t.bidResults.map((b, i) => (
                        <tr key={i}>
                          <td className="t">{b.rank ? `L${b.rank}` : '—'}</td>
                          <td className={b.isOurCompany ? 't' : ''}>
                            {b.bidderName}{b.isOurCompany && <span className="pill p-info" style={{ marginLeft: 8 }}>Us</span>}
                          </td>
                          <td>
                            {b.attendedTec
                              ? <span className={`pill ${b.qualified ? 'p-good' : 'p-mute'}`}>{b.qualified ? 'Qualified' : 'Not qualified'}</span>
                              : <span style={{ color: 'var(--muted)' }}>Not at TEC</span>}
                          </td>
                          <td className="num">{inr(b.finalPrice)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        </div>

        <div className="g" style={{ alignContent: 'start' }}>
          <div className="card">
            <h2>Pricing</h2>
            <dl className="facts">
              <Fact t="Quoted price" v={inr(t.quotedPrice)} />
              <Fact t="Cost price (from Tech)" v={inr(t.costPrice)} />
              <Fact
                t="Margin"
                v={margin == null ? '—' : (
                  <span className={margin < 0 ? 'down' : 'up'}>
                    {inr(margin)} ({marginPct!.toFixed(1)}%){margin < 0 ? ', below cost' : ''}
                  </span>
                )}
              />
              {t.order && <Fact t="Delivery date" v={fmtDate(t.order.deliveryDate)} />}
            </dl>
          </div>
          <div className="card">
            <h2>TEC</h2>
            <dl className="facts">
              <Fact t="Date and time" v={fmtDateTime(t.tecDateTime)} />
              <Fact t="Venue" v={t.tecVenue} />
              <Fact t="Attending from Tech" v={[...t.tecAttendees.filter((a) => a.side === 'TECH').map((a) => a.user.name), ...(t.tecOtherTech ?? [])].join(', ') || '—'} />
              <Fact t="Attending from Sales" v={[...t.tecAttendees.filter((a) => a.side === 'SALES').map((a) => a.user.name), ...(t.tecOtherSales ?? [])].join(', ') || '—'} />
              <Fact
                t="Did we qualify?"
                v={t.qualified == null ? '—' : t.qualified
                  ? <span className="pill p-good">Qualified</span>
                  : <span><span className="pill p-bad">Not qualified</span>{t.disqualifyReason && <span style={{ display: 'block', fontWeight: 400, marginTop: 4 }}>{t.disqualifyReason}</span>}</span>}
              />
            </dl>
          </div>
          <div className="card">
            <h2>Documents <small>{t.documents.length}</small></h2>
            {DOC_GROUPS.map((g) => {
              const docs = t.documents.filter((d) => g.types.includes(d.type));
              const canAdd = g.upload && can(g.upload.edit) && g.upload.statuses.includes(t.status) && !g.upload.panelStatuses.includes(t.status);
              if (!docs.length && !canAdd) return null;
              return (
                <div key={g.title} style={{ marginBottom: 14 }}>
                  <div className="eyebrow-sm">{g.title}</div>
                  <DocList tender={t} docs={docs} canRemove={!!canAdd} onChanged={reload} />
                  {canAdd && <div style={{ marginTop: 10 }}><DocUploader tender={t} type={g.upload!.type} onDone={reload} /></div>}
                </div>
              );
            })}
            {t.documents.length === 0 && <p style={{ color: 'var(--muted)', margin: 0 }}>No documents you can see yet.</p>}
          </div>
        </div>
      </div>
    </>
  );
}

/** Green banner for a won tender, red for one that ended without an order. */
function OutcomeBanner({ tender: t }: { tender: Tender }) {
  const l1 = t.bidResults.find((b) => b.rank === 1);
  const lastNo = t.techDecisions.find((d) => d.decision === 'NO');
  const text: Partial<Record<TenderStatus, React.ReactNode>> = {
    WON: <><b>Won.</b> Inside FPV is L1{l1?.finalPrice ? ` at ${inr(l1.finalPrice)}` : ''}. Record the purchase order to complete the tender.</>,
    ORDER_RECEIVED: <><b>Order received.</b> Delivery due by {fmtDate(t.order?.deliveryDate ?? null)}.</>,
    LOST: <><b>Lost.</b> {l1 ? `L1 was ${l1.bidderName}${l1.finalPrice ? ` at ${inr(l1.finalPrice)}` : ''}.` : 'Another bidder was L1.'}</>,
    DISQUALIFIED: <><b>Disqualified at the TEC.</b> {t.disqualifyReason ?? ''}</>,
    NOT_BIDDING: <><b>Not bidding.</b> {lastNo?.reason ?? ''}</>,
  };
  const tone = OUTCOME_TONE[t.status];
  if (!tone || !text[t.status]) return null;
  return <div className={`alert ${tone === 'won' ? 'good' : 'bad'} outcome`} role="status">{text[t.status]}</div>;
}

function Fact({ t, v }: { t: string; v: React.ReactNode }) {
  return (
    <div>
      <dt>{t}</dt>
      <dd>{v ?? '—'}</dd>
    </div>
  );
}

/** Admin (Users & roles Edit) can hand the tender to another owner. */
function OwnerControl({ tender, onDone }: { tender: Tender; onDone: () => void }) {
  const { can } = useAuth();
  const [people, setPeople] = useState<Employee[]>([]);
  const [ownerId, setOwnerId] = useState(tender.owner?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allowed = can('users.edit');

  useEffect(() => {
    if (allowed) api<Employee[]>('/employees').then((l) => setPeople(l.filter((e) => e.isActive !== false))).catch(() => {});
  }, [allowed]);

  if (!allowed) return null;
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api(`/tenders/${tender.id}/owner`, { method: 'PATCH', body: { ownerId } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="row">
      <label className="sr" htmlFor="owner">Owner</label>
      <select id="owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
        {people.map((p) => <option key={p.id} value={p.id}>Owner: {p.name} ({p.role.name})</option>)}
      </select>
      <button type="button" className="btn" disabled={busy || !ownerId || ownerId === tender.owner?.id} onClick={save}>
        {busy ? <span className="spin" /> : null} Change owner
      </button>
      {error && <span className="down" style={{ fontSize: 12.5 }}>{error}</span>}
    </div>
  );
}
