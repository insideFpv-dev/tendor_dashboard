'use client';

import { IconPencil, IconPlus, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CorrectStep, canCorrectStep, fieldLabel, showValue } from '@/components/CorrectStep';
import { AddOrderDialog } from '@/components/AddOrder';
import { DocList, DocUploader } from '@/components/Documents';
import { Margin } from '@/components/Margin';
import {
  ApplyForm, CompetitorsForm, CostForm, FinalForm, PrebidForm, QualificationForm, ReviewForm, TecSalesForm, TecTechForm,
} from '@/components/StepForms';
import {
  CancelDialog, CompanyDocsOnBid, CorrigendaCard, EntryPassTable, ItemsCard, ItemsTable, MatchingOfferCard, NoBidDialog, QueriesCard, RaCard, RepresentationCard,
} from '@/components/TenderExtras';
import { setCrumb } from '@/components/TopBar';
import { Activity } from '@/components/Activity';
import { announceSaved, Fact, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  fmtDate, fmtDateTime, fmtShort, initials, inr, isWon, NO_BID_CATEGORY, SPEC_LABEL, STATE_LABEL, STATE_PILL, STEP_TITLES, STEPS_TOTAL, waited,
  type StepRow, type StepStatus, type Tender, tenderDefaults } from '@/lib/types';

type Tab = 'details' | 'tech' | 'apply' | 'tec' | 'final' | 'order' | 'docs';
const TABS: { id: Tab; label: string; steps?: number[] }[] = [
  { id: 'details', label: 'Details', steps: [1] },
  { id: 'tech', label: 'Tech & Cost', steps: [2, 3] },
  { id: 'apply', label: 'Application', steps: [4] },
  { id: 'tec', label: 'Pre-bid & TEC', steps: [5, 6, 7, 8] },
  { id: 'final', label: 'Final Bidding', steps: [9, 10] },
  { id: 'order', label: 'Order & Delivery', steps: [11, 12, 13, 14, 15, 16] },
  { id: 'docs', label: 'Documents' },
];
const TAB_OF_STEP = (n: number): Tab => TABS.find((x) => x.steps?.includes(n))?.id ?? 'details';
/** Module whose View permission shows each step (Part D). */
const STEP_VIEW: Record<number, string[]> = {
  1: ['bid_upload.view', 'tech_review.view'], 2: ['tech_review.view'], 3: ['costing.view'], 4: ['apply.view'], 5: ['prebid.view'],
  6: ['tec_team.view', 'tec_tech.view'], 7: ['tec_competitors.view'], 8: ['tec_outcome.view'], 9: ['final_prices.view'], 10: ['final_prices.view'],
  11: ['supply_orders.view'], 12: ['epbg.view'], 13: ['delivery.view'], 14: ['atp.view'], 15: ['payment.view'], 16: ['payment.view'],
};
const STATUS_PILL: Record<StepStatus, [string, string]> = {
  done: ['pill p-good', 'Done'], now: ['pill p-info', 'Now'], optional: ['pill p-mute', 'Optional'],
  locked: ['pill p-mute', 'Locked'], skipped: ['pill p-mute', 'Skipped'], closed: ['pill p-bad', 'Closed here'],
};
const SHORT: Record<number, string> = {
  1: 'Upload', 2: 'Feasibility', 3: 'Cost Price', 4: 'Apply', 5: 'Pre-bid', 6: 'TEC Team', 7: 'Competitors', 8: 'Clarifications & Qualified',
  9: 'RA & Final Prices', 10: 'Result', 11: 'Supply Order', 12: 'ePBG', 13: 'Delivery', 14: 'ATP', 15: 'CRAC & Invoice', 16: 'Payment',
};

export default function TenderPage() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const { data: raw, error, reload } = useLoad<Tender>(`/tenders/${id}`);
  const t = tenderDefaults(raw);
  const tabParam = search.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(tabParam ?? 'details');
  const [dialog, setDialog] = useState<'nobid' | 'cancel' | null>(null);

  // Open on the tab of the current step the first time
  useEffect(() => {
    if (t && !tabParam) setTab(TAB_OF_STEP(Math.min(t.currentStep, 16)));
    if (t) setCrumb(t.bidNo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.id]);
  function choose(next: Tab) {
    setTab(next);
    router.replace(`/tenders/${id}?tab=${next}`, { scroll: false });
  }
  // A step was finished here: go to the next step's tab and bring its card into view
  const lastStep = useRef<number | null>(null);
  useEffect(() => {
    if (!t) return;
    const before = lastStep.current;
    lastStep.current = t.currentStep;
    if (before == null || before === t.currentStep) return;
    const n = Math.min(t.currentStep, 16);
    const next = TAB_OF_STEP(n);
    if (next !== tab) choose(next);
    window.setTimeout(() => document.getElementById(`step-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.currentStep]);

  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!t) return <div style={{ color: 'var(--muted)' }}><span className="spin" /> Loading tender…</div>;

  const fullBid = can('bid_upload.view'); // Tech: bid no, item, quantity, closing date and the tech spec only
  const open = t.state === 'OPEN';
  const won = isWon(t.state);
  const canSee = (n: number) => (STEP_VIEW[n] ?? []).some(can);
  const tabs = TABS.filter((x) => !x.steps || x.steps.some(canSee));
  const current = t.steps.find((s) => s.n === t.currentStep);
  const stage = t.currentStep <= 4 ? 'Bid' : t.currentStep <= 10 ? 'Evaluation' : 'Order';
  const status = won && t.currentStep > 16 ? ['p-good', 'Completed and paid']
    : open || won ? [won ? 'p-good' : 'p-info', `${stage} · step ${Math.min(t.currentStep, 16)} of ${STEPS_TOTAL}`]
      : [t.state === 'NO_BID' || t.state === 'CANCELLED' ? 'p-mute' : 'p-bad', STATE_LABEL[t.state]];
  const actions = [
    open && t.currentStep <= 4 && can('bid_upload.edit') && can('act_cancel.view') && { label: 'Mark as No-bid', run: () => setDialog('nobid') },
    (open || (won && t.currentStep < 17)) && can('bid_upload.edit') && can('act_cancel.view') && { label: 'Cancelled by Buyer', run: () => setDialog('cancel') },
  ].filter(Boolean) as { label: string; run: () => void }[];

  return (
    <>
      <div className="fv-head">
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <h1>{fullBid ? (t.customerName ?? 'Customer not set') : (t.itemCategory ?? 'Item not set')}</h1>
          <span className={`pill ${status[0]}`}>● {status[1]}</span>
          <span className="mono muted">{t.bidNo}</span>
        </div>
        <div className="row">
          {actions.length > 0 && <ActionsMenu actions={actions} />}
        </div>
      </div>

      <Outcome t={t} />

      <div className="fv">
        <aside className="fv-side">
          <SideBar t={t} reload={reload} canSee={canSee} />
        </aside>
        <div className="fv-main">
          <div className="card fv-card">
            {can('workflow_strip.view') && (
              <div className="wf" aria-label="Workflow">
                {t.steps.map((s) => (
                  <button key={s.n} type="button" className={`wf-s ${s.status}${s.n === t.currentStep && (open || won) ? ' cur' : ''}`}
                    title={`${s.title} · ${s.who} · ${STATUS_PILL[s.status][1]}`} disabled={!canSee(s.n)} onClick={() => choose(TAB_OF_STEP(s.n))}>
                    {s.n} · {SHORT[s.n]}
                  </button>
                ))}
                {current && (open || won) && <span className="wf-next">Next: {t.next.text}</span>}
              </div>
            )}
            <div className="tabs" role="tablist">
              {tabs.map((x) => (
                <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => choose(x.id)}>{x.label}</button>
              ))}
            </div>
            <div className="fv-body">
              {tab === 'details' && <DetailsTab t={t} reload={reload} canSee={canSee} />}
              {tab === 'tech' && <TechTab t={t} reload={reload} canSee={canSee} />}
              {tab === 'apply' && <ApplyTab t={t} reload={reload} />}
              {tab === 'tec' && <TecTab t={t} reload={reload} canSee={canSee} />}
              {tab === 'final' && <FinalTab t={t} reload={reload} />}
              {tab === 'order' && <OrderTab t={t} reload={reload} />}
              {tab === 'docs' && <DocsTab t={t} reload={reload} />}
            </div>
          </div>

          {can('act_correct.view') && !!t.stepLogs?.length && <Corrections t={t} />}
          {!!t.activityLogs?.length && <Activity logs={t.activityLogs!} />}
        </div>
      </div>

      {dialog === 'nobid' && <NoBidDialog t={t} reload={reload} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && <CancelDialog t={t} reload={reload} onClose={() => setDialog(null)} />}
    </>
  );
}

function ActionsMenu({ actions }: { actions: { label: string; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-wrap">
      <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>Actions ▾</button>
      {open && (
        <div className="menu" role="menu" onMouseLeave={() => setOpen(false)}>
          {actions.map((a) => <button key={a.label} type="button" role="menuitem" onClick={() => { setOpen(false); a.run(); }}>{a.label}</button>)}
        </div>
      )}
    </div>
  );
}

/** Left column of the form view: owner, attachments, next deadlines, tags, created. */
function SideBar({ t, reload, canSee }: { t: Tender; reload: () => void; canSee: (n: number) => boolean }) {
  const { can } = useAuth();
  const deadlines: [string, string | null][] = [];
  if (t.state === 'OPEN') {
    if (t.prebidDateTime && new Date(t.prebidDateTime) > new Date()) deadlines.push(['Pre-bid', t.prebidDateTime]);
    if (t.bidEndDate && new Date(t.bidEndDate) > new Date()) deadlines.push(['Bid closes', t.bidEndDate]);
    if (t.tecDateTime && new Date(t.tecDateTime) > new Date()) deadlines.push(['TEC', t.tecDateTime]);
    for (const q of t.queries ?? []) if (!q.repliedAt) deadlines.push(['Query reply', q.replyDue]);
    if (t.representation?.outcome === 'PENDING' && t.representation.deadline) deadlines.push(['Representation', t.representation.deadline]);
    if (t.matchingOffer && !t.matchingOffer.decision) deadlines.push(['Matching offer reply', t.matchingOffer.respondBy]);
  }
  if (t.supplyOrder && !t.supplyOrder.delivery?.doneAt) deadlines.push(['Deliver by', t.supplyOrder.deliverBy]);
  deadlines.sort((a, b) => new Date(a[1]!).getTime() - new Date(b[1]!).getTime());
  const tags = [
    t.reverseAuction && 'RA', t.emdExempt && 'EMD exempt', t.autoExtendDays && `Auto-extend +${t.autoExtendDays}d`,
    t.matchingOffer && (t.matchingOffer.preference === 'MSE' ? 'MSE' : 'MII Class-1'), t.onHold && 'On hold',
  ].filter(Boolean) as string[];
  return (
    <>
      <div className="fs">
        <div className="fs-l">Owner</div>
        <div className="person"><span className="av">{initials(t.owner?.name ?? '?')}</span>{t.owner?.name ?? 'Not set'}</div>
        <OwnerControl tender={t} onDone={reload} />
      </div>
      <CoWorkers t={t} reload={reload} />
      {(t.techAssignee || (can('tech_assign.view') && t.state === 'OPEN' && t.currentStep <= 3)) && <TechAssignee t={t} reload={reload} />}
      <div className="fs">
        <div className="fs-l">Item × quantity</div>
        <div>{t.itemCategory ?? '—'} × {t.quantity ?? '—'}</div>
      </div>
      {canSee(4) && t.quotedPrice && (
        <div className="fs">
          <div className="fs-l">Quoted price</div>
          <div>{inr(t.quotedPrice)}{t.costPrice && <Margin price={t.quotedPrice} cost={t.costPrice} />}</div>
        </div>
      )}
      <div className="fs">
        <div className="fs-l">Attachments · {t.documents.length}</div>
        {t.documents.slice(0, 5).map((d) => <div key={d.id} className="fs-file">{d.title ?? d.fileName}{d.duplicateOf && <span className="pill p-warn" style={{ marginLeft: 6 }}>Duplicate</span>}</div>)}
        {t.documents.length > 5 && <div className="hint">+{t.documents.length - 5} more in Documents</div>}
      </div>
      {deadlines.length > 0 && (
        <div className="fs">
          <div className="fs-l">Next Deadlines</div>
          {deadlines.slice(0, 5).map(([k, v], i) => {
            const days = v ? Math.ceil((new Date(v).getTime() - Date.now()) / 86_400_000) : null;
            return <div key={i}>{k} · <b style={days != null && days <= 2 ? { color: "var(--bad)" } : undefined}>{fmtShort(v)}</b></div>;
          })}
        </div>
      )}
      {tags.length > 0 && (
        <div className="fs">
          <div className="fs-l">Tags</div>
          <div className="chips">{tags.map((x) => <span key={x} className="tag">{x}</span>)}</div>
        </div>
      )}
      <div className="fs hint">
        Created {fmtShort(t.createdAt, false)}<br />Modified {waited(t.updatedAt) === 'Today' ? 'today' : `${waited(t.updatedAt)} ago`}
      </div>
    </>
  );
}

function Outcome({ t }: { t: Tender }) {
  if (t.state === 'OPEN') return null;
  const text = {
    OPEN: null,
    WON: <><b>Won.</b> insideFPV is L1.{t.currentStep === 11 ? ' Next: the supply order.' : ''}</>,
    WON_MATCHED: <><b>Won by matching L1.</b> {t.matchingOffer?.quantityAwarded ? `${t.matchingOffer.quantityAwarded} units awarded.` : ''}</>,
    LOST: <><b>Lost.</b> {t.lostReason ?? ''}</>,
    DISQUALIFIED: <><b>Disqualified.</b> {t.disqualifyReason ?? t.lostReason ?? ''}</>,
    NO_BID: <><b>No-bid{t.noBidCategory ? ` (${NO_BID_CATEGORY[t.noBidCategory] ?? t.noBidCategory})` : ''}.</b> {t.noBidReason ?? ''}</>,
    CANCELLED: <><b>Cancelled by the buyer{t.cancelledOn ? ` on ${fmtDate(t.cancelledOn)}` : ''}.</b> {t.cancelReason ?? t.lostReason?.replace(/^Cancelled: /, '') ?? ''}</>,
  }[t.state];
  return <div className={`alert ${isWon(t.state) ? 'good' : 'bad'} outcome`} role="status">{text}</div>;
}

// ───────────── All 16 steps ─────────────

function Overview({ t, canSee }: { t: Tender; canSee: (n: number) => boolean }) {
  return (
    <div className="card">
      <h2>All 16 Steps <small>Each step unlocks when the one before it is done; ePBG runs alongside delivery</small></h2>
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
      if (t.representation?.outcome === 'PENDING') return `Disqualified · representation pending${t.representation.deadline ? ` (by ${fmtShort(t.representation.deadline, false)})` : ''}`;
      if (t.qualified === true) return `We qualified · ${t.competitors.filter((c) => !c.isUs && c.qualified).length} competitor(s) qualified`;
      if (t.qualified === false) return `Not qualified · ${t.disqualifyReason ?? ''}`;
      return '';
    case 9:
      if (s.status === 'locked') return t.bidEndDate ? `After the bid closes, ${fmtShort(t.bidEndDate)}` : 'After we qualify';
      return [t.raResult?.madeRa != null && (t.raResult.madeRa ? `RA: closed L${t.raResult.closingRank ?? '?'}` : 'Not in the RA'), us?.rank && `We were L${us.rank} at ${inr(us.finalPrice)}`].filter(Boolean).join(' · ');
    case 10:
      if (t.matchingOffer && !t.matchingOffer.decision) return `Matching offer: answer by ${fmtShort(t.matchingOffer.respondBy, false)}`;
      return s.status === 'done' ? STATE_LABEL[t.state] : 'Won if we are L1, or L2/L3 matching L1';
    case 11: return t.supplyOrder ? `${t.supplyOrder.orderNo ?? ''} · ${fmtShort(t.supplyOrder.orderDate, false)} · deliver by ${fmtShort(t.supplyOrder.deliverBy, false)}` : 'Order date, days, location, final BOM';
    case 12: return t.supplyOrder?.epbg ? 'ePBG submitted' : 'Accounts submits the ePBG, alongside delivery';
    case 13: return t.supplyOrder?.delivery?.doneAt ? `Delivered ${fmtShort(t.supplyOrder.delivery.doneAt, false)}` : 'Lots with challans, acceptance letter, training sheet, deliverables';
    case 14: return t.supplyOrder?.atp?.completedAt ? `Completed ${fmtShort(t.supplyOrder.atp.completedAt, false)}`
      : t.supplyOrder?.atp?.at ? `${fmtShort(t.supplyOrder.atp.at)} · ${t.supplyOrder.atp.location ?? ''}` : 'Drone acceptance certificate → Completed';
    case 15: return t.supplyOrder && ['INVOICED', 'PAYMENT_RECEIVED'].includes(t.supplyOrder.stage) ? 'CRAC received, invoice raised' : 'CRAC from the buyer, then our invoice';
    case 16: return t.supplyOrder?.payment ? `Paid ${fmtShort(t.supplyOrder.payment.receivedOn, false)}` : 'Amount received, with deductions';
    default: return '';
  }
}

// ───────────── A step on a tab ─────────────

function StepCard(props: { t: Tender; n: number; reload: () => void; children: React.ReactNode; extra?: React.ReactNode }) {
  const { can } = useAuth();
  const s = props.t.steps[props.n - 1]!;
  const [pill, label] = STATUS_PILL[s.status];
  const admin = can('act_correct.view'); // the Correct a finished step switch
  return (
    <div className={`card stepcard ${s.status}`} id={`step-${s.n}`} style={{ scrollMarginTop: 64 }}>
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

// ───────────── Details: step 1, items, corrigenda, all steps ─────────────

function DetailsTab({ t, reload, canSee }: { t: Tender; reload: () => void; canSee: (n: number) => boolean }) {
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
        <ItemsCard t={t} reload={reload} />
        <div style={{ marginTop: 14 }}><DocList tender={t} docs={spec} empty="No documents" /></div>
        {at(1) && can('bid_upload.edit') && (
          <div className="row end"><Link className="btn pri" href={`/tenders/new?id=${t.id}`}>Check details and send to Tech</Link></div>
        )}
      </StepCard>
      {canSee(1) && <CorrigendaCard t={t} reload={reload} />}
      <Overview t={t} canSee={canSee} />
    </div>
  );
}

// ───────────── Tech & Cost: steps 2–3 ─────────────

function TechTab({ t, reload, canSee }: { t: Tender; reload: () => void; canSee: (n: number) => boolean }) {
  const { can } = useAuth();
  const at = (n: number) => t.state === 'OPEN' && t.currentStep === n;
  return (
    <div className="g">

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
              {t.items.length > 0 && <div style={{ marginTop: 12 }}><ItemsTable t={t} /></div>}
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
    </div>
  );
}

// ───────────── Application: step 4 ─────────────

function ApplyTab({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const at = (n: number) => t.state === 'OPEN' && t.currentStep === n;
  return (
    <div className="g">
      {(
        <StepCard t={t} n={4} reload={reload}>
          {at(4) && can('apply.edit') ? <ApplyForm tender={t} onDone={reload} /> : t.appliedAt ? (
            <>
              <dl className="facts">
                <Fact t="Applied on GeM" v={fmtDateTime(t.appliedAt)} />
                <Fact t="Quoted price" v={<>{inr(t.quotedPrice)}<Margin price={t.quotedPrice} cost={t.costPrice} /></>} />
                <Fact t="EMD" v={t.emdExempt ? 'Exempt (DPIIT startup)' : inr(t.emdAmount)} />
              </dl>
              {t.items.length > 0 && <div style={{ marginTop: 12 }}><ItemsTable t={t} /></div>}
              <div style={{ marginTop: 12 }}>
                <DocList tender={t} docs={t.documents.filter((d) => d.type === 'BID_SUBMISSION')} empty="No application documents"
                  canRemove={can('apply.edit') && t.state === 'OPEN' && t.currentStep <= 9} onChanged={reload} />
                {can('apply.edit') && t.state === 'OPEN' && t.currentStep <= 9 && <div style={{ marginTop: 10 }}><DocUploader tender={t} type="BID_SUBMISSION" onDone={reload} /></div>}
              </div>
              <CompanyDocsOnBid t={t} editable={can('apply.edit') && t.state === 'OPEN' && t.currentStep >= 4 && t.currentStep <= 9} />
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
          <EntryPassTable tenderId={t.id} people={t.tecAttendees.map((a) => ({ userId: a.user.id, name: a.user.name, side: a.side === 'TECH' ? 'Tech' : 'Sales', status: t.entryPass?.[a.user.id] ?? 'MISSING' }))} />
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
          <Editable canEdit={open && can('tec_competitors.edit')} hasValue={others.length > 0}
            form={<CompetitorsForm tender={t} onDone={reload} />}
            summary={others.length ? (
              <div className="chips">{others.map((c) => <Link key={c.competitorId} className="chip" href={`/competitors?id=${c.competitorId}`}>{c.competitor.name}</Link>)}</div>
            ) : <Waiting t={t} n={7} who="Sales" />} />
        </StepCard>
      )}

      {canSee(8) && (
        <StepCard t={t} n={8} reload={reload}>
          {open && t.currentStep === 8 && can('tec_outcome.edit') && !t.next.blocked && !t.representation ? <QualificationForm tender={t} onDone={reload} /> : t.qualified != null ? (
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
          <RepresentationCard t={t} reload={reload} />
        </StepCard>
      )}

      <QueriesCard t={t} reload={reload} />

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
      <StepCard t={t} n={9} reload={reload} extra={<RaCard t={t} reload={reload} />}>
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
          ? <p style={{ margin: 0 }}><span className={STATE_PILL[t.state]}>{STATE_LABEL[t.state]}</span> {t.state === 'WON_MATCHED' ? 'Won by matching L1 under purchase preference.' : 'Decided automatically from L1.'}</p>
          : <p className="muted" style={{ margin: 0 }}>Set automatically when the final prices are saved: won if insideFPV is L1. As L2/L3 with MSE or Make in India preference, a matching offer can still win part of the quantity.</p>}
        <MatchingOfferCard t={t} reload={reload} />
      </StepCard>
    </div>
  );
}

// ───────────── Order & delivery: steps 11–16 ─────────────

function OrderTab({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const o = t.supplyOrder;
  const STAGE: Record<string, string> = { SUPPLY_ORDER: 'Supply order', DELIVERY: 'Delivery', ATP: 'ATP', COMPLETED: 'Completed', INVOICED: 'Invoiced', PAYMENT_RECEIVED: 'Payment received' };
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
        ) : isWon(t.state) ? (
          <>
            <p className="muted" style={{ marginTop: 0 }}>This bid is won and has no supply order yet.</p>
            {can('supply_orders.edit') && <button type="button" className="btn pri" onClick={() => setAdding(true)}>Enter supply order</button>}
          </>
        ) : <p className="muted" style={{ margin: 0 }}>These steps open once the bid is won.</p>}
      </div>
      <div className="card">
        <h2>Steps 11–16</h2>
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
  if (!can('act_owner.view')) return null;
  if (!open) return <button type="button" className="btn sm" onClick={() => setOpen(true)}>Change owner</button>;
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

/** Team members (co-workers): same access as the owner within their own role (brief v2, Part D). */
function CoWorkers({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const people = useEmployees();
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = t.coWorkers ?? [];
  const canEdit = can('act_owner.view');
  if (!list.length && !canEdit) return null;
  const ids = list.map((c) => c.userId);
  async function save(next: string[], done: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/tenders/${t.id}/co-workers`, { method: 'PUT', body: { userIds: next } });
      announceSaved(done);
      setAdding(false);
      setPick('');
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const choices = people.filter((p) => p.id !== (t.owner?.id ?? '') && p.isActive !== false && !ids.includes(p.id));
  return (
    <div className="fs">
      <div className="fs-l">Team members</div>
      {list.length ? list.map((c) => (
        <div key={c.userId} className="person">
          <span className="av">{initials(c.user.name)}</span>{c.user.name}
          {canEdit && (
            <button type="button" className="btn ghost sm" style={{ marginLeft: 'auto' }} disabled={busy} title={`Remove ${c.user.name} from the team`} aria-label={`Remove ${c.user.name}`}
              onClick={() => save(ids.filter((x) => x !== c.userId), `${c.user.name} removed from the team`)}><IconX className="i" stroke={1.8} /></button>
          )}
        </div>
      )) : <div className="muted">None</div>}
      {canEdit && (adding ? (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <select aria-label="Team member to add" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose a person…</option>
            {choices.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role.name})</option>)}
          </select>
          <button type="button" className="btn pri sm" disabled={busy || !pick} onClick={() => save([...ids, pick], 'Team member added')}>Add</button>
          <button type="button" className="btn ghost sm" onClick={() => { setAdding(false); setPick(''); }}>Cancel</button>
        </div>
      ) : (
        <button type="button" className="btn sm" onClick={() => setAdding(true)}><IconPlus className="i" stroke={2} /> Add Team Member</button>
      ))}
      {error && <span style={{ color: 'var(--bad)', fontSize: 12.5 }}>{error}</span>}
    </div>
  );
}

/** Tech desk assignment (Tech Manager): the engineer who does feasibility and cost price. */
function TechAssignee({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const people = useEmployees();
  const [error, setError] = useState('');
  const canEdit = can('tech_assign.view') && t.state === 'OPEN' && t.currentStep <= 3;
  return (
    <div className="fs">
      <div className="fs-l">Assigned in Tech</div>
      {canEdit ? (
        <select aria-label="Assigned in Tech" value={t.techAssignee?.id ?? ''} onChange={async (e) => {
          setError('');
          try {
            await api(`/tenders/${t.id}/tech-assignee`, { method: 'PUT', body: { userId: e.target.value || null } });
            reload();
          } catch (err) {
            setError((err as Error).message);
          }
        }}>
          <option value="">Not assigned</option>
          {people.filter((p) => p.isActive !== false && /tech/i.test(p.role.name)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      ) : <div className="person"><span className="av">{initials(t.techAssignee?.name ?? '?')}</span>{t.techAssignee?.name ?? 'Not assigned'}</div>}
      {error && <span style={{ color: 'var(--bad)', fontSize: 12.5 }}>{error}</span>}
    </div>
  );
}
