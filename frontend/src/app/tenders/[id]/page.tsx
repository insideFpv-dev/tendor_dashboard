'use client';

import { IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CorrectStep, canCorrectStep, fieldLabel, showValue } from '@/components/CorrectStep';
import { AddOrderDialog } from '@/components/AddOrder';
import { DocList, DocUploader } from '@/components/Documents';
import { Margin } from '@/components/Margin';
import {
  ApplyForm, CompetitorsForm, CostForm, FinalForm, PrebidForm, QualificationForm, ReviewForm, TecSalesForm, TecTechForm,
} from '@/components/StepForms';
import { Fact, ReasonDialog, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  daysLeftLabel, fmtDate, fmtDateTime, fmtShort, inr, SPEC_LABEL, STEP_TITLES, type StepRow, type StepStatus, type Tender,
} from '@/lib/types';

type Tab = 'overview' | 'bid' | 'tec' | 'final' | 'order' | 'docs';
const TABS: { id: Tab; label: string; steps?: number[] }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'bid', label: 'Bid & Tech', steps: [1, 2, 3, 4] },
  { id: 'tec', label: 'Pre-bid & TEC', steps: [5, 6, 7, 8] },
  { id: 'final', label: 'Final Bidding', steps: [9, 10] },
  { id: 'order', label: 'Order & Delivery', steps: [11, 12, 13, 14] },
  { id: 'docs', label: 'Documents' },
];
/** Module whose View permission shows each step (Part D). */
const STEP_VIEW: Record<number, string[]> = {
  1: ['bid_upload.view'], 2: ['tech_review.view'], 3: ['costing.view'], 4: ['apply.view'], 5: ['prebid.view'],
  6: ['tec_team.view', 'tec_tech.view'], 7: ['tec_competitors.view'], 8: ['tec_outcome.view'], 9: ['final_prices.view'], 10: ['final_prices.view'],
  11: ['supply_orders.view'], 12: ['delivery.view'], 13: ['atp.view'], 14: ['payment.view'],
};
const STATUS_PILL: Record<StepStatus, [string, string]> = {
  done: ['pill p-good', 'Done'], now: ['pill p-info', 'Now'], optional: ['pill p-mute', 'Optional'],
  locked: ['pill p-mute', 'Locked'], skipped: ['pill p-mute', 'Skipped'], closed: ['pill p-bad', 'Closed here'],
};

export default function TenderPage() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { can, user } = useAuth();
  const { data: t, error, reload } = useLoad<Tender>(`/tenders/${id}`);
  const tabParam = search.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(tabParam ?? 'overview');
  const [dialog, setDialog] = useState<'nobid' | 'cancel' | null>(null);

  // Open on the tab of the current step the first time
  useEffect(() => {
    if (t && !tabParam) setTab(t.steps.find((s) => s.n === t.currentStep)?.tab ?? 'overview');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.id]);
  function choose(next: Tab) {
    setTab(next);
    router.replace(`/tenders/${id}?tab=${next}`, { scroll: false });
  }

  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!t) return <div style={{ color: 'var(--muted)' }}><span className="spin" /> Loading tender…</div>;

  const fullBid = can('bid_upload.view'); // Tech: bid no, item, quantity, closing date and the tech spec only
  const open = t.state === 'OPEN';
  const canSee = (n: number) => (STEP_VIEW[n] ?? []).some(can);
  const tabs = TABS.filter((x) => !x.steps || x.steps.some(canSee));
  const current = t.steps.find((s) => s.n === t.currentStep);
  const tone = t.state === 'WON' ? 'won' : t.state === 'OPEN' ? '' : 'lost';

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb">
            <Link href={t.currentStep <= 4 && open ? '/bids' : '/evaluation'}>{t.currentStep <= 4 && open ? 'Bids' : 'Evaluation'}</Link>
            {' / '}<span className="mono">{t.bidNo}</span>
          </div>
          <h1>{fullBid ? (t.customerName ?? 'Customer not set') : (t.itemCategory ?? 'Item not set')}</h1>
          <p>
            {[`${t.itemCategory ?? 'Item'} × ${t.quantity ?? '—'}`, fullBid && [t.organisation, t.ministry].filter(Boolean).join(', '), t.owner && `Owner: ${t.owner.name}`]
              .filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="row">
          <span className={`step-tag ${tone}`}>
            {t.state === 'WON' && t.currentStep > 14 ? 'Completed and paid' : open || t.state === 'WON' ? `Step ${t.currentStep} of 14 · ${current?.title ?? ''}` : t.state === 'NO_BID' ? 'No-bid' : t.state === 'LOST' ? 'Lost' : 'Cancelled'}
          </span>
          {open && t.currentStep <= 4 && can('bid_upload.edit') && <button type="button" className="btn" onClick={() => setDialog('nobid')}>Mark as No-bid</button>}
          {open && can('bid_upload.edit') && <button type="button" className="btn ghost" onClick={() => setDialog('cancel')}>Cancelled by Buyer</button>}
          <OwnerControl tender={t} onDone={reload} />
        </div>
      </div>

      <Outcome t={t} />

      <div className="g g4">
        <div className={`card kpi ${t.urgency === 'red' ? 'kpi-bad' : ''}`}>
          <div className="l">Bid closes</div>
          <div className="v sm">{fmtShort(t.bidEndDate)}</div>
          <div className="d">{t.daysLeft != null ? daysLeftLabel(t.daysLeft) : fmtDate(t.bidEndDate)}</div>
        </div>
        {can('apply.view') ? (
          <div className="card kpi">
            <div className="l">Quoted price</div>
            <div className="v sm">{inr(t.quotedPrice)}</div>
            <div className="d">{t.quotedPrice && t.quantity ? `${inr(Math.round(Number(t.quotedPrice) / t.quantity))} per unit` : 'Entered at step 4'}</div>
          </div>
        ) : (
          <div className="card kpi"><div className="l">Item × quantity</div><div className="v sm">{t.quantity ?? '—'}</div><div className="d">{t.itemCategory}</div></div>
        )}
        {can('costing.view') ? (
          <div className="card kpi kpi-bad">
            <div className="l">Cost price (Tech)</div>
            <div className="v sm">{inr(t.costPrice)}</div>
            <div className="d"><Margin price={t.quotedPrice} cost={t.costPrice} />{!t.costPrice && 'Entered at step 3'}</div>
          </div>
        ) : (
          <div className="card kpi">
            <div className="l">TEC</div>
            <div className="v sm">{t.tecDateTime ? fmtShort(t.tecDateTime) : '—'}</div>
            <div className="d">{t.tecVenue ?? 'Date and place set at step 6'}</div>
          </div>
        )}
        {fullBid ? (
          <div className="card kpi">
            <div className="l">EMD · ePBG</div>
            <div className="v sm">{inr(t.emdAmount)}</div>
            <div className="d">{t.epbgPercent ? `ePBG ${Number(t.epbgPercent)}% · ${t.epbgDuration ?? '—'} months` : 'No ePBG'}</div>
          </div>
        ) : (
          <div className="card kpi"><div className="l">Bid no.</div><div className="v sm mono">{t.bidNo}</div></div>
        )}
      </div>

      <div className="tabs big" role="tablist">
        {tabs.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => choose(x.id)}>
            {x.label}<small>{tabNote(x, t)}</small>
          </button>
        ))}
      </div>

      {tab === 'overview' && <Overview t={t} canSee={canSee} />}
      {tab === 'bid' && <BidTab t={t} reload={reload} canSee={canSee} />}
      {tab === 'tec' && <TecTab t={t} reload={reload} canSee={canSee} />}
      {tab === 'final' && <FinalTab t={t} reload={reload} />}
      {tab === 'order' && <OrderTab t={t} reload={reload} />}
      {tab === 'docs' && <DocsTab t={t} reload={reload} />}

      {user?.role === 'Admin' && !!t.stepLogs?.length && <Corrections t={t} />}

      {dialog === 'nobid' && (
        <ReasonDialog title="Mark as no-bid" intro="The bid closes and stays in the records with your reason." label="Reason" action="Mark as no-bid" danger
          onClose={() => setDialog(null)} onSubmit={async (reason) => { await api(`/tenders/${t.id}/no-bid`, { body: { reason } }); reload(); }} />
      )}
      {dialog === 'cancel' && (
        <ReasonDialog title="Cancelled by the buyer" intro="Use this when the buyer cancels or withdraws the bid on GeM. Scheduled meetings are cancelled too."
          label="Reason or corrigendum reference" action="Mark as cancelled" danger
          onClose={() => setDialog(null)} onSubmit={async (reason) => { await api(`/tenders/${t.id}/cancel`, { body: { reason } }); reload(); }} />
      )}
    </>
  );
}

function tabNote(x: (typeof TABS)[number], t: Tender): string {
  if (x.id === 'overview') return 'All 14 steps';
  if (x.id === 'docs') return `${t.documents.length} file${t.documents.length === 1 ? '' : 's'}`;
  const st = x.steps!.map((n) => t.steps[n - 1]!.status).filter((s) => s !== 'optional');
  const range = `Steps ${x.steps![0]}–${x.steps![x.steps!.length - 1]}`;
  const word = st.includes('now') ? 'now' : st.includes('closed') ? 'closed' : st.length && st.every((s) => s === 'done') ? 'done' : st.every((s) => s === 'skipped') ? 'skipped' : 'locked';
  return `${range} · ${word}`;
}

function Outcome({ t }: { t: Tender }) {
  if (t.state === 'OPEN') return null;
  const text = {
    WON: <><b>Won.</b> insideFPV is L1. Next: the supply order.</>,
    LOST: <><b>Lost.</b> {t.lostReason ?? ''}</>,
    NO_BID: <><b>No-bid.</b> {t.noBidReason ?? ''}</>,
    CANCELLED: <><b>Cancelled by the buyer.</b> {t.lostReason?.replace(/^Cancelled: /, '') ?? ''}</>,
  }[t.state];
  return <div className={`alert ${t.state === 'WON' ? 'good' : 'bad'} outcome`} role="status">{text}</div>;
}

// ───────────── Overview: all 14 steps ─────────────

function Overview({ t, canSee }: { t: Tender; canSee: (n: number) => boolean }) {
  return (
    <div className="card">
      <h2>All 14 Steps <small>Each step unlocks when the one before it is done</small></h2>
      <div className="tw">
        <table className="steps-table">
          <thead><tr><th style={{ width: 40 }}>#</th><th>Step</th><th>Who</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>
            {t.steps.map((s) => (
              <tr key={s.n} className={s.status === 'now' ? 'now' : ''}>
                <td>{s.n}</td>
                <td className={s.status === 'now' ? 't' : ''}>{s.title}</td>
                <td className="wrap muted">{s.who}</td>
                <td><span className={STATUS_PILL[s.status][0]}>{STATUS_PILL[s.status][1]}</span></td>
                <td className="wrap">{canSee(s.n) ? stepDetail(s, t) : doneBy(s)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const doneBy = (s: StepRow) => (s.done ? `${fmtShort(s.done.at, false)} · ${s.done.by}` : '');
const names = (list: { user: { name: string } }[], others: string[] = []) => [...list.map((a) => a.user.name), ...others].join(', ');

function stepDetail(s: StepRow, t: Tender): string {
  const by = doneBy(s);
  const us = t.competitors.find((c) => c.isUs);
  const tecSales = t.tecAttendees.filter((a) => a.side === 'SALES');
  const tecTech = t.tecAttendees.filter((a) => a.side === 'TECH');
  switch (s.n) {
    case 1: return by;
    case 2: {
      const d = t.techDecisions[0];
      if (!d) return t.onHold ? 'On hold' : '';
      return `${d.decision === 'YES' ? 'Yes' : d.decision === 'NO' ? 'No' : `On hold until ${fmtShort(d.reviewOn, false)}`} · ${fmtShort(d.createdAt, false)} · ${d.decidedBy.name}`;
    }
    case 3: return t.costPrice ? `${inr(t.costPrice)}${by ? ` · ${by}` : ''}` : by;
    case 4: return t.appliedAt ? `Documents + quoted ${inr(t.quotedPrice)} · ${fmtShort(t.appliedAt, false)}` : '';
    case 5:
      if (t.prebidHeld === false) return 'No pre-bid for this bid';
      if (t.prebidAttending === true) return [fmtShort(t.prebidDateTime, false), t.prebidVenue, names(t.prebidAttendees, t.prebidOtherAttendees)].filter(Boolean).join(' · ');
      if (t.prebidAttending === false) return `Not attending · ${t.prebidSkipReason ?? ''}`;
      return t.prebidDateTime ? `${fmtShort(t.prebidDateTime)} · ${t.prebidVenue ?? ''}` : '';
    case 6: {
      const parts = [
        t.tecDateTime && `${fmtShort(t.tecDateTime)} · ${t.tecVenue ?? ''}`,
        t.projectManager && `PM: ${t.projectManager.name}`,
        (tecSales.length || t.tecOtherSales.length) && `Sales: ${names(tecSales, t.tecOtherSales)}`,
        (tecTech.length || t.tecOtherTech.length) && `Tech: ${names(tecTech, t.tecOtherTech)}`,
      ].filter(Boolean);
      return parts.join(' · ');
    }
    case 7: {
      const n = t.competitors.filter((c) => !c.isUs).length;
      return n ? `${n} entered${t.tecDateTime && s.status === 'now' ? ` · before ${fmtShort(t.tecDateTime, false)}` : ''}` : '';
    }
    case 8:
      if (s.status === 'locked' && t.tecDateTime) return `Unlocks ${fmtShort(t.tecDateTime, false)}`;
      if (t.qualified === true) return `We qualified · ${t.competitors.filter((c) => !c.isUs && c.qualified).length} competitor(s) qualified`;
      if (t.qualified === false) return `Not qualified · ${t.disqualifyReason ?? ''}`;
      return '';
    case 9:
      if (s.status === 'locked') return t.bidEndDate ? `After the bid closes, ${fmtShort(t.bidEndDate)}` : 'After we qualify';
      return us?.rank ? `We were L${us.rank} at ${inr(us.finalPrice)}` : '';
    case 10: return s.status === 'done' ? (t.state === 'WON' ? 'Won' : 'Lost') : 'Won if we are L1';
    case 11: return t.supplyOrder ? `${t.supplyOrder.orderNo ?? ''} · ${fmtShort(t.supplyOrder.orderDate, false)} · deliver by ${fmtShort(t.supplyOrder.deliverBy, false)}` : 'Order date, days, location, final BOM';
    case 12: return t.supplyOrder?.delivery?.doneAt ? `Delivered ${fmtShort(t.supplyOrder.delivery.doneAt, false)}` : 'Challan, acceptance letter, training sheet, deliverables';
    case 13: return t.supplyOrder?.atp?.completedAt ? `Completed ${fmtShort(t.supplyOrder.atp.completedAt, false)}`
      : t.supplyOrder?.atp?.at ? `${fmtShort(t.supplyOrder.atp.at)} · ${t.supplyOrder.atp.location ?? ''}` : 'Drone acceptance certificate → Completed';
    case 14: return t.supplyOrder?.payment ? `Paid ${fmtShort(t.supplyOrder.payment.receivedOn, false)}` : 'Date money reached the bank';
    default: return '';
  }
}

// ───────────── A step on a tab ─────────────

function StepCard(props: { t: Tender; n: number; reload: () => void; children: React.ReactNode; extra?: React.ReactNode }) {
  const { user } = useAuth();
  const s = props.t.steps[props.n - 1]!;
  const [pill, label] = STATUS_PILL[s.status];
  const admin = user?.role === 'Admin';
  return (
    <div className={`card stepcard ${s.status}`}>
      <div className="stepcard-h">
        <div>
          <div className="eyebrow">Step {s.n} · {s.who}</div>
          <h2 style={{ margin: '2px 0 0' }}>{STEP_TITLES[s.n]}</h2>
        </div>
        <div className="row">
          {s.done && <span className="hint">{s.done.by} · {fmtDateTime(s.done.at)}</span>}
          <span className={pill}>{label}</span>
        </div>
      </div>
      {props.children}
      {admin && canCorrectStep(s.n) && (s.status === 'done' || s.status === 'closed') && <CorrectStep tender={props.t} step={s.n} onDone={props.reload} />}
      {props.extra}
    </div>
  );
}

/** Shows the form when it's this user's turn; otherwise what was entered. "Change" reopens an editable form. */
function Editable(props: { canEdit: boolean; form: React.ReactNode; summary: React.ReactNode; hasValue: boolean; changeLabel?: string }) {
  const [editing, setEditing] = useState(false);
  // Close the "Change" form once it's saved (the summary above shows the new values)
  useEffect(() => {
    const close = () => setEditing(false);
    window.addEventListener('step-saved', close);
    return () => window.removeEventListener('step-saved', close);
  }, []);
  if (props.canEdit && (!props.hasValue || editing)) {
    return (
      <>
        {props.form}
        {props.hasValue && <button type="button" className="btn ghost sm" onClick={() => setEditing(false)}>Cancel changes</button>}
      </>
    );
  }
  return (
    <>
      {props.summary}
      {props.canEdit && props.hasValue && (
        <div className="row end"><button type="button" className="btn sm" onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> {props.changeLabel ?? 'Change'}</button></div>
      )}
    </>
  );
}

function Waiting({ t, n, who }: { t: Tender; n: number; who: string }) {
  const s = t.steps[n - 1]!;
  if (s.status === 'locked') return <p className="muted" style={{ margin: 0 }}>Unlocks after step {n - 1}.</p>;
  if (s.status === 'skipped') return <p className="muted" style={{ margin: 0 }}>Not reached: the bid closed before this step.</p>;
  if (s.status === 'now' && t.next.blocked) return <div className="alert warn">{t.next.blocked}</div>;
  if (s.status === 'now') return <p className="muted" style={{ margin: 0 }}>Waiting for {who}.</p>;
  return null;
}

// ───────────── Bid & Tech: steps 1–4 ─────────────

function BidTab({ t, reload, canSee }: { t: Tender; reload: () => void; canSee: (n: number) => boolean }) {
  const { can } = useAuth();
  const at = (n: number) => t.state === 'OPEN' && t.currentStep === n;
  const spec = t.documents.filter((d) => d.type === 'TECH_SPEC' || d.type === 'BID_DOCUMENT' || d.type === 'OTHER');
  return (
    <div className="g">
      <StepCard t={t} n={1} reload={reload}>
        <dl className="facts">
          <Fact t="Bid no." v={<span className="mono">{t.bidNo}</span>} />
          <Fact t="Item" v={t.itemCategory} />
          <Fact t="Quantity" v={t.quantity} />
          <Fact t="Bid closes" v={fmtDateTime(t.bidEndDate)} />
          {canSee(1) && (
            <>
              <Fact t="Bid opens" v={fmtDateTime(t.bidOpeningAt)} />
              <Fact t="Released" v={fmtDate(t.bidReleaseDate)} />
              <Fact t="EMD" v={inr(t.emdAmount)} />
              <Fact t="ePBG" v={t.epbgPercent ? `${Number(t.epbgPercent)}% for ${t.epbgDuration ?? '—'} months` : '—'} />
              <Fact t="Offer validity" v={t.offerValidityDays ? `${t.offerValidityDays} days` : null} />
              <Fact t="Reverse auction" v={t.reverseAuction == null ? null : t.reverseAuction ? 'Yes' : 'No'} />
              <Fact t="Customer" v={t.customer ? <Link href={`/customers?id=${t.customer.id}`}>{t.customerName}</Link> : t.customerName} />
              <Fact t="Address" v={t.customerAddress} />
            </>
          )}
        </dl>
        <div style={{ marginTop: 14 }}><DocList tender={t} docs={spec} empty="No documents" /></div>
        {at(1) && can('bid_upload.edit') && (
          <div className="row end"><Link className="btn pri" href={`/tenders/new?id=${t.id}`}>Check details and send to Tech</Link></div>
        )}
      </StepCard>

      {canSee(2) && (
        <StepCard t={t} n={2} reload={reload}>
          {at(2) && can('tech_review.edit') ? <ReviewForm tender={t} onDone={reload} /> : (
            <>
              <SpecTable t={t} />
              <Decisions t={t} />
              {!t.techDecisions.length && <Waiting t={t} n={2} who="Tech" />}
            </>
          )}
        </StepCard>
      )}

      {canSee(3) && (
        <StepCard t={t} n={3} reload={reload}>
          {at(3) && can('costing.edit') ? <CostForm tender={t} onDone={reload} /> : t.costPrice ? (
            <>
              <dl className="facts"><Fact t="Cost price" v={inr(t.costPrice)} /></dl>
              {t.bomItems.length > 0 && (
                <div className="tw" style={{ marginTop: 12 }}>
                  <table>
                    <thead><tr><th>Item</th><th>Manufacturer / brand</th><th className="num">Qty</th></tr></thead>
                    <tbody>{t.bomItems.map((b, i) => <tr key={i}><td>{b.description}</td><td>{b.make ?? '—'}</td><td className="num">{b.quantity}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </>
          ) : <Waiting t={t} n={3} who="Tech" />}
        </StepCard>
      )}

      {canSee(4) && (
        <StepCard t={t} n={4} reload={reload}>
          {at(4) && can('apply.edit') ? <ApplyForm tender={t} onDone={reload} /> : t.appliedAt ? (
            <>
              <dl className="facts">
                <Fact t="Applied on GeM" v={fmtDateTime(t.appliedAt)} />
                <Fact t="Quoted price" v={<>{inr(t.quotedPrice)}<Margin price={t.quotedPrice} cost={t.costPrice} /></>} />
              </dl>
              <div style={{ marginTop: 12 }}>
                <DocList tender={t} docs={t.documents.filter((d) => d.type === 'BID_SUBMISSION')} empty="No application documents"
                  canRemove={can('apply.edit') && t.state === 'OPEN' && t.currentStep <= 9} onChanged={reload} />
                {can('apply.edit') && t.state === 'OPEN' && t.currentStep <= 9 && <div style={{ marginTop: 10 }}><DocUploader tender={t} type="BID_SUBMISSION" onDone={reload} /></div>}
              </div>
            </>
          ) : <Waiting t={t} n={4} who="Sales" />}
        </StepCard>
      )}
    </div>
  );
}

function SpecTable({ t }: { t: Tender }) {
  if (!t.specRequirements.length) return null;
  return (
    <div className="tw" style={{ marginBottom: 12 }}>
      <table>
        <thead><tr><th>Requirement</th><th>We</th><th>Note</th></tr></thead>
        <tbody>
          {t.specRequirements.map((r, i) => (
            <tr key={i}>
              <td className="wrap">{r.text}</td>
              <td><span className={`pill ${r.result === 'MET' ? 'p-good' : r.result === 'DEVIATION' ? 'p-warn' : 'p-bad'}`}>{SPEC_LABEL[r.result]}</span></td>
              <td className="wrap muted">{r.note ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Decisions({ t }: { t: Tender }) {
  if (!t.techDecisions.length) return null;
  const label = { YES: ['Yes', 'p-good'], NO: ['No', 'p-bad'], ON_HOLD: ['On hold', 'p-warn'] } as const;
  return (
    <ul className="tl">
      {t.techDecisions.map((d, i) => (
        <li key={i}>
          <b><span className={`pill ${label[d.decision][1]}`}>{label[d.decision][0]}</span></b>
          {d.reason && <div style={{ marginTop: 4 }}>{d.reason}</div>}
          <span>{d.decidedBy.name}, {fmtDateTime(d.createdAt)}{d.reviewOn ? ` · review on ${fmtDate(d.reviewOn)}` : ''}</span>
        </li>
      ))}
    </ul>
  );
}

// ───────────── Pre-bid & TEC: steps 5–8 ─────────────

function TecTab({ t, reload, canSee }: { t: Tender; reload: () => void; canSee: (n: number) => boolean }) {
  const { can } = useAuth();
  const open = t.state === 'OPEN';
  const beforeClose = !t.bidEndDate || new Date() < new Date(t.bidEndDate);
  const tecSteps = open && (t.currentStep === 6 || t.currentStep === 7);
  const tecSales = t.tecAttendees.filter((a) => a.side === 'SALES');
  const tecTech = t.tecAttendees.filter((a) => a.side === 'TECH');
  const others = t.competitors.filter((c) => !c.isUs);

  return (
    <div className="g">
      {canSee(5) && (
        <StepCard t={t} n={5} reload={reload}>
          <Editable canEdit={open && beforeClose && can('prebid.edit')} hasValue={t.prebidHeld != null || t.prebidAttending != null}
            form={<PrebidForm tender={t} onDone={reload} />}
            summary={
              t.prebidHeld === false ? <p style={{ margin: 0 }}>No pre-bid meeting for this bid.</p> : (
                <dl className="facts">
                  <Fact t="Date and time" v={fmtDateTime(t.prebidDateTime)} />
                  <Fact t="Place" v={t.prebidVenue} />
                  <Fact t="Attending" v={t.prebidAttending == null ? 'Not recorded' : t.prebidAttending ? names(t.prebidAttendees, t.prebidOtherAttendees) : 'No'} />
                  {t.prebidAttending === false && <Fact t="Reason" v={t.prebidSkipReason} />}
                </dl>
              )
            } />
        </StepCard>
      )}

      {canSee(6) && (
        <StepCard t={t} n={6} reload={reload}>
          <dl className="facts" style={{ marginBottom: 14 }}>
            <Fact t="TEC date and time" v={fmtDateTime(t.tecDateTime)} />
            <Fact t="TEC place" v={t.tecVenue} />
            {can('tec_team.view') && <Fact t="Project manager" v={t.projectManager?.name} />}
            {can('tec_team.view') && <Fact t="Attending from Sales" v={names(tecSales, t.tecOtherSales)} />}
            <Fact t="Attending from Tech" v={names(tecTech, t.tecOtherTech)} />
          </dl>
          {tecSteps && can('tec_team.edit') && (
            <div className="subcard">
              <h3 className="sub">Sales: date, place, project manager and Sales attendees</h3>
              <Editable canEdit hasValue={!!t.tecDateTime && !!t.projectManager && tecSales.length + t.tecOtherSales.length > 0}
                form={<TecSalesForm tender={t} onDone={reload} />} summary={null} changeLabel="Change Sales details" />
            </div>
          )}
          {tecSteps && can('tec_tech.edit') && (
            <div className="subcard">
              <h3 className="sub">Tech: who from Tech goes</h3>
              <Editable canEdit hasValue={tecTech.length + t.tecOtherTech.length > 0}
                form={<TecTechForm tender={t} onDone={reload} />} summary={null} changeLabel="Change Tech attendees" />
            </div>
          )}
          {!tecSteps && t.steps[5]!.status !== 'done' && <Waiting t={t} n={6} who="Sales and Tech" />}
        </StepCard>
      )}

      {canSee(7) && (
        <StepCard t={t} n={7} reload={reload}>
          <Editable canEdit={open && (t.currentStep === 7 || t.currentStep === 8) && can('tec_competitors.edit')} hasValue={others.length > 0}
            form={<CompetitorsForm tender={t} onDone={reload} />}
            summary={others.length ? (
              <div className="chips">{others.map((c) => <Link key={c.competitorId} className="chip" href={`/competitors?id=${c.competitorId}`}>{c.competitor.name}</Link>)}</div>
            ) : <Waiting t={t} n={7} who="Sales" />} />
        </StepCard>
      )}

      {canSee(8) && (
        <StepCard t={t} n={8} reload={reload}>
          {open && t.currentStep === 8 && can('tec_outcome.edit') && !t.next.blocked ? <QualificationForm tender={t} onDone={reload} /> : t.qualified != null ? (
            <>
              <dl className="facts" style={{ marginBottom: 12 }}>
                <Fact t="insideFPV" v={t.qualified ? <span className="pill p-good">Qualified</span> : <span className="pill p-bad">Not qualified</span>} />
                {t.qualified === false && <Fact t="Reason" v={t.disqualifyReason} />}
              </dl>
              <div className="chips">
                {others.map((c) => (
                  <span key={c.competitorId} className={`pill ${c.qualified ? 'p-good' : 'p-mute'}`}>{c.competitor.name}: {c.qualified ? 'qualified' : 'not qualified'}</span>
                ))}
              </div>
            </>
          ) : <Waiting t={t} n={8} who="Sales" />}
        </StepCard>
      )}

      {(can('tec_team.view') || can('tec_outcome.view')) && (
        <div className="card">
          <h2>TEC Documents <small>Minutes, letters from the buyer, comparison sheets</small></h2>
          <DocList tender={t} docs={t.documents.filter((d) => d.type === 'TEC_DOCUMENT')} empty="No TEC documents yet"
            canRemove={open && t.currentStep >= 6 && t.currentStep <= 9 && can('tec_team.edit')} onChanged={reload} />
          {open && t.currentStep >= 6 && t.currentStep <= 9 && can('tec_team.edit') && <div style={{ marginTop: 10 }}><DocUploader tender={t} type="TEC_DOCUMENT" onDone={reload} /></div>}
        </div>
      )}
    </div>
  );
}

// ───────────── Final bidding: steps 9–10 ─────────────

function FinalTab({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const ranked = [...t.competitors].filter((c) => c.rank != null || c.finalPrice != null).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const us = t.competitors.find((c) => c.isUs);
  return (
    <div className="g">
      <StepCard t={t} n={9} reload={reload}>
        {t.state === 'OPEN' && t.currentStep === 9 && can('final_prices.edit') && !t.next.blocked ? <FinalForm tender={t} onDone={reload} /> : ranked.length ? (
          <div className="tw">
            <table>
              <thead><tr><th>Rank</th><th>Bidder</th><th className="num">Final price</th><th className="num">Gap to us</th></tr></thead>
              <tbody>
                {ranked.map((c) => (
                  <tr key={c.competitorId} className={c.isUs ? 'us' : ''}>
                    <td className="t">{c.rank ? `L${c.rank}` : '—'}</td>
                    <td className={c.isUs ? 't' : ''}>{c.competitor.name}{c.isUs && <span className="pill p-info" style={{ marginLeft: 8 }}>Us</span>}</td>
                    <td className="num">{inr(c.finalPrice)}</td>
                    <td className="num">{!c.isUs && us?.finalPrice && c.finalPrice ? `${(((Number(c.finalPrice) - Number(us.finalPrice)) / Number(us.finalPrice)) * 100).toFixed(1)}%` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Waiting t={t} n={9} who="Sales" />}
      </StepCard>
      <StepCard t={t} n={10} reload={reload}>
        {t.steps[9]!.status === 'done'
          ? <p style={{ margin: 0 }}>{t.state === 'WON' ? <span className="pill p-good">Won</span> : <span className="pill p-bad">Lost</span>} Decided automatically from L1.</p>
          : <p className="muted" style={{ margin: 0 }}>Set automatically when the final prices are saved: won if insideFPV is L1.</p>}
      </StepCard>
    </div>
  );
}

// ───────────── Order & delivery: steps 11–14 ─────────────

function OrderTab({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const o = t.supplyOrder;
  const STAGE: Record<string, string> = { SUPPLY_ORDER: 'Supply order', DELIVERY: 'Delivery', ATP: 'ATP', COMPLETED: 'Completed', PAYMENT_RECEIVED: 'Payment received' };
  return (
    <div className="g">
      <div className="card">
        <h2>
          Supply order
          {o && <Link className="btn pri sm" href={`/orders/${o.id}`}>Open the order</Link>}
        </h2>
        {o ? (
          <dl className="facts">
            <Fact t="Order no." v={<span className="mono">{o.orderNo}</span>} />
            <Fact t="Order date" v={fmtDate(o.orderDate)} />
            <Fact t="Deliver at site by" v={`${fmtDate(o.deliverBy)} (${o.daysToDeliver} days)`} />
            <Fact t="Dispatch from Surat by" v={o.dispatchBy ? fmtDate(o.dispatchBy) : null} />
            <Fact t="Delivery place" v={[o.deliveryCity, o.deliveryState].filter(Boolean).join(', ')} />
            <Fact t="Stage" v={STAGE[o.stage]} />
          </dl>
        ) : t.state === 'WON' ? (
          <>
            <p className="muted" style={{ marginTop: 0 }}>This bid is won and has no supply order yet.</p>
            {can('supply_orders.edit') && <button type="button" className="btn pri" onClick={() => setAdding(true)}>Enter supply order</button>}
          </>
        ) : <p className="muted" style={{ margin: 0 }}>These steps open once the bid is won.</p>}
      </div>
      <div className="card">
        <h2>Steps 11–14</h2>
        <ol className="mini-steps">
          {t.steps.slice(10).map((s) => <li key={s.n}><b>{s.n}. {s.title}</b> · {s.who} <span className={STATUS_PILL[s.status][0]}>{STATUS_PILL[s.status][1]}</span>{s.done && <span className="hint"> {s.done.by} · {fmtShort(s.done.at, false)}</span>}</li>)}
        </ol>
      </div>
      {adding && (
        <AddOrderDialog tenderId={t.id} bids={[{ id: t.id, bidNo: t.bidNo, customerName: t.customerName, customerAddress: t.customerAddress, itemCategory: t.itemCategory, quantity: t.quantity }]}
          onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); reload(); router.push(`/orders/${id}`); }} />
      )}
    </div>
  );
}

// ───────────── Documents: every file, all stages ─────────────

const STAGES: { id: string; label: string }[] = [
  { id: 'BID', label: 'Bid' }, { id: 'TEC', label: 'TEC' }, { id: 'ORDER', label: 'Supply order' }, { id: 'DELIVERY', label: 'Delivery' }, { id: 'ATP', label: 'ATP' },
];

function DocsTab({ t, reload }: { t: Tender; reload: () => void }) {
  const groups = STAGES.map((g) => ({ ...g, docs: t.documents.filter((d) => (d.stage ?? 'BID') === g.id) })).filter((g) => g.docs.length);
  return (
    <div className="card">
      <h2>Documents <small>Every file you can see on this tender</small></h2>
      {!groups.length && <p className="muted" style={{ margin: 0 }}>No documents you can see yet.</p>}
      {groups.map((g) => (
        <div key={g.id} style={{ marginBottom: 16 }}>
          <div className="eyebrow-sm">{g.label}</div>
          <DocList tender={t} docs={g.docs} onChanged={reload} />
        </div>
      ))}
    </div>
  );
}

// ───────────── Admin: correction log ─────────────

function Corrections({ t }: { t: Tender }) {
  return (
    <div className="card">
      <h2>Corrections <small>Admin only</small></h2>
      <ul className="tl">
        {t.stepLogs!.map((l) => (
          <li key={l.id}>
            <b>Step {l.step} · {fieldLabel(l.field ?? '')}: {showValue(l.field ?? '', l.oldValue)} → {showValue(l.field ?? '', l.newValue)}</b>
            {l.reason && <div style={{ marginTop: 4 }}>{l.reason}</div>}
            <span>{l.byUser.name}, {fmtDateTime(l.at)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Admin (Users & roles Edit) can hand the tender to another owner. */
function OwnerControl({ tender, onDone }: { tender: Tender; onDone: () => void }) {
  const { can } = useAuth();
  const people = useEmployees();
  const [open, setOpen] = useState(false);
  const [ownerId, setOwnerId] = useState(tender.owner?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!can('users.edit')) return null;
  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>Change Owner</button>;
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api(`/tenders/${tender.id}/owner`, { method: 'PATCH', body: { ownerId } });
      setOpen(false);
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
        {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.name})</option>)}
      </select>
      <button type="button" className="btn pri" disabled={busy || !ownerId || ownerId === tender.owner?.id} onClick={save}>{busy && <span className="spin" />} Save</button>
      <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
      {error && <span className="down" style={{ fontSize: 12.5 }}>{error}</span>}
    </div>
  );
}
