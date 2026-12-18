'use client';

import { IconAlertTriangle, IconChevronDown, IconCircleCheck, IconCircleX, IconCopy, IconFileText, IconHistory, IconMapPin, IconNote, IconPencil, IconPlus, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CorrectStep, canCorrectStep, fieldLabel, showValue } from '@/components/CorrectStep';
import { AddOrderDialog } from '@/components/AddOrder';
import { DocActions, DocList, DocUploader } from '@/components/Documents';
import { fmtRange } from '@/lib/ist';
import { Margin } from '@/components/Margin';
import { SpecsCard } from '@/components/SpecsCard';
import {
  ApplyForm, CompetitorsForm, CostForm, FinalForm, PrebidForm, QualificationForm, ReviewForm, TecTeamForm,
} from '@/components/StepForms';
import {
  CancelDialog, CompanyDocsOnBid, CorrigendaCard, EntryPassTable, ItemsTable, MatchingOfferCard, NoBidDialog, QueriesCard, RaCard, RepresentationCard,
} from '@/components/TenderExtras';
import { setCrumb } from '@/components/TopBar';
import { Activity } from '@/components/Activity';
import { ReasonDialog, announceSaved, Arr, Dialog, Fact, useEmployees, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  fmtDate, fmtDateTime, fmtShort, inr, isWon, NO_BID_CATEGORY, SPEC_LABEL, STATE_LABEL, STATE_PILL, STEP_TITLES,
  type StepRow, type StepStatus, type Tender, type TenderDocument, tenderDefaults } from '@/lib/types';

/**
 * Bid page (tender workspace): title, a status line, one row of key facts, then one tab per phase.
 * Each phase tab shows the next action and a table of its activities; an activity opens in a drawer
 * on the right with its form or what was entered.
 */
type Tab = 'bid' | 'eval' | 'order' | 'money' | 'docs';
const PHASES: { id: Tab; label: string; title: string; steps: number[] }[] = [
  { id: 'bid', label: 'Bid', title: 'Bid Activities', steps: [1, 2, 3, 4] },
  { id: 'eval', label: 'Evaluation', title: 'Evaluation Activities', steps: [5, 6, 7, 8, 9, 10] },
  { id: 'order', label: 'Order', title: 'Order Activities', steps: [11, 12, 13, 14] },
  { id: 'money', label: 'Money', title: 'Money Activities', steps: [15, 16] },
];
const TAB_OF_STEP = (n: number): Tab => PHASES.find((x) => x.steps.includes(n))?.id ?? 'bid';
/** Old ?tab= links (emails, My Work, other pages) still open the right tab. */
const TAB_ALIAS: Record<string, Tab> = {
  bid: 'bid', tech: 'bid', apply: 'bid', details: 'bid', eval: 'eval', tec: 'eval', final: 'eval', order: 'order', money: 'money', docs: 'docs',
};
/** Module whose View permission shows each step (Part D). */
const STEP_VIEW: Record<number, string[]> = {
  1: ['bid_upload.view', 'tech_review.view'], 2: ['tech_review.view'], 3: ['costing.view'], 4: ['apply.view'], 5: ['prebid.view'],
  6: ['tec_team.view', 'tec_tech.view'], 7: ['tec_competitors.view'], 8: ['tec_outcome.view'], 9: ['final_prices.view'], 10: ['final_prices.view'],
  11: ['supply_orders.view'], 12: ['epbg.view'], 13: ['delivery.view'], 14: ['atp.view'], 15: ['payment.view'], 16: ['payment.view'],
};
/** Who can work a step (its Edit permission). */
const STEP_EDIT: Record<number, string[]> = {
  1: ['bid_upload.edit'], 2: ['tech_review.edit'], 3: ['costing.edit'], 4: ['apply.edit'], 5: ['prebid.edit'], 6: ['tec_team.edit', 'tec_tech.edit'],
  7: ['tec_competitors.edit'], 8: ['tec_outcome.edit'], 9: ['final_prices.edit'], 10: [], 11: ['supply_orders.edit'], 12: ['epbg.edit'],
  13: ['delivery.edit'], 14: ['atp.edit'], 15: ['payment.edit'], 16: ['payment.edit'],
};
const ROW_TITLE: Record<number, string> = { 1: 'Bid Details' };
/** Short department names for the activities table (the step's own "who" text can be a sentence). */
const DEPT: Record<number, string> = {
  1: 'Sales', 2: 'Tech', 3: 'Tech', 4: 'Sales', 5: 'Sales', 6: 'Sales + Tech', 7: 'Sales', 8: 'Sales + Tech', 9: 'Sales', 10: 'Automatic',
  11: 'Sales', 12: 'Accounts', 13: 'Sales', 14: 'Tech + Sales', 15: 'Accounts', 16: 'Accounts',
};
const STATUS_TEXT: Record<StepStatus, [string, string]> = {
  done: ['Completed', 'good'], now: ['Action Required', 'pending'], todo: ['To Do', 'pending'], optional: ['Optional', ''],
  locked: ['Locked', ''], skipped: ['Skipped', ''], closed: ['Closed Here', 'bad'],
};
/** Each half of the TEC team: from the server (it can see both halves), else worked out here. */
function tecSidesOf(t: Tender) {
  return t.tecSides ?? {
    sales: !!t.tecDateTime && !!t.projectManager && (t.tecAttendees.some((a) => a.side === 'SALES') || t.tecOtherSales.length > 0),
    tech: t.tecAttendees.some((a) => a.side === 'TECH') || t.tecOtherTech.length > 0,
  };
}

/**
 * Step 6 is split: Sales gives the date, place, PM and Sales attendees; Tech picks the Tech attendees.
 * Someone who does only one side and has done it sees who the step waits for, not "Action required".
 */
function splitWait(t: Tender, n: number, can: (p: string) => boolean): [string, string] | null {
  if (n !== 6 || t.steps[5]?.status !== 'now') return null;
  const sales = can('tec_team.edit'), tech = can('tec_tech.edit');
  if (sales === tech) return null; // Admin (both) or neither
  const { sales: salesDone, tech: techDone } = tecSidesOf(t);
  if (sales && salesDone && !techDone) return ['Waiting for Tech', ''];
  if (tech && techDone && !salesDone) return ['Waiting for Sales', ''];
  return null;
}
const WIDE = new Set([1, 2, 4, 6, 8, 9]);
const WIDER = new Set([8]); // TEC result: wide tables side by side
const MID = new Set([4]); // Apply on GeM: documents and quoted price side by side
type DrawerId = number | 'queries' | 'tecdocs';

/** Two letters for an avatar: first letters of the first two words, or the first two letters of one word. */
const ini2 = (name?: string | null) => {
  const w = (name ?? '?').trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0]![0]! + w[1]![0]! : (w[0] ?? '?').slice(0, 2)).toUpperCase();
};
const Av = ({ name }: { name?: string | null }) => <span className="av" title={name ?? undefined}>{ini2(name)}</span>;

export default function TenderPage() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { can, user } = useAuth();
  const { data: raw, error, reload } = useLoad<Tender>(`/tenders/${id}`);
  const t = tenderDefaults(raw);
  const tabParam = TAB_ALIAS[search.get('tab') ?? ''] ?? null;
  const [tab, setTab] = useState<Tab>(tabParam ?? 'bid');
  const [drawer, setDrawer] = useState<DrawerId | null>(null);
  const [dialog, setDialog] = useState<'nobid' | 'cancel' | 'delete' | 'reopen' | null>(null);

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
  // A step was finished in the drawer: close it and show the tab of the next step
  const lastStep = useRef<number | null>(null);
  useEffect(() => {
    if (!t) return;
    const before = lastStep.current;
    lastStep.current = t.currentStep;
    if (before == null || before === t.currentStep) return;
    setDrawer(null);
    const next = TAB_OF_STEP(Math.min(t.currentStep, 16));
    if (next !== tab) choose(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.currentStep]);

  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!t) return <div style={{ color: 'var(--muted)' }}><span className="spin" /> Loading Tender…</div>;

  const fullBid = can('bid_upload.view'); // Tech: bid no, item, quantity, closing date and the tech spec only
  const open = t.state === 'OPEN';
  const won = isWon(t.state);
  const canSee = (n: number) => (STEP_VIEW[n] ?? []).some(can);
  const phases = PHASES.filter((x) => x.steps.some(canSee));
  const current = t.steps.find((s) => s.n === t.currentStep);
  const [statusText, statusCls] = won && t.currentStep > 16 ? ['Completed and Paid', 'good']
    : open ? [current?.title ?? 'In Progress', '']
      : won ? [`${STATE_LABEL[t.state]} · ${current?.title ?? ''}`, 'good']
        : [STATE_LABEL[t.state], 'bad'];
  const tags = [
    t.onHold && 'On Hold',
  ].filter(Boolean) as string[];
  const closedEarly = t.state === 'NO_BID' || t.state === 'CANCELLED';
  const actions = [
    open && t.currentStep <= 4 && can('bid_upload.edit') && can('act_cancel.view') && { label: 'Mark as No-Bid', run: () => setDialog('nobid') },
    (open || (won && t.currentStep < 17)) && can('bid_upload.edit') && can('act_cancel.view') && { label: 'Cancelled by Buyer', run: () => setDialog('cancel') },
    closedEarly && can('bid_upload.edit') && can('act_cancel.view') && { label: 'Reopen Bid', run: () => setDialog('reopen') },
    user?.realRole === 'Admin' && !user?.viewAs && { label: 'Delete Bid Permanently', run: () => setDialog('delete') },
  ].filter(Boolean) as { label: string; run: () => void }[];
  const phase = PHASES.find((x) => x.id === tab);

  return (
    <div className="bp">
      <div className="bp-eyebrow">{open ? 'Bid' : 'Tender Record'}</div>
      <div className="bp-head">
        {/* Customer is the title; the item (drone) goes in the line under it. Without Bid upload access: the item */}
        <h1>{fullBid && t.customerName ? t.customerName : t.itemCategory ?? 'Item Not Set'}</h1>
        {actions.length > 0 && <ActionsMenu actions={actions} />}
      </div>
      <div className="bp-sub">
        {open ? <span className={`bp-st ${statusCls}`}><i />{statusText}</span> : <span className={`bp-pill ${won ? 'good' : t.state === 'CANCELLED' || t.state === 'NO_BID' ? 'closed' : statusCls}`}>{won ? '✓ ' : ''}{STATE_LABEL[t.state]}</span>}
        {won && current && t.currentStep <= 16 && <span className="bp-pill warn">{current.title} · Action Required</span>}
        {won && t.currentStep > 16 && <span className="bp-pill good">Paid</span>}
        <span className="mono">{t.bidNo}</span>
        {fullBid && t.customerName && t.itemCategory && <><span aria-hidden="true">·</span><span className="bp-item" title={t.itemCategory}>{t.itemCategory}</span></>}
        <span aria-hidden="true">·</span><span>Qty {t.quantity ?? '—'}</span>
        {tags.map((x) => <span key={x} className="bp-tag">{x}</span>)}
      </div>

      <BidFacts t={t} reload={reload} canSee={canSee} onFiles={() => choose('docs')} />
      <Outcome t={t} phases={phases.map((x) => ({ id: x.id, label: x.label, steps: t.steps.filter((st) => x.steps.includes(st.n) && canSee(st.n)) }))} onTab={choose} onReopen={closedEarly && can('bid_upload.edit') && can('act_cancel.view') ? () => setDialog('reopen') : undefined} />

      <nav className="bp-tabs" role="tablist" aria-label="Bid sections">
        {phases.map((x) => {
          const steps = t.steps.filter((st) => x.steps.includes(st.n) && canSee(st.n));
          const done = steps.filter((st) => st.status === 'done' || st.status === 'skipped').length;
          // Green tick only when every activity was actually done (skipped after a cancel or no-bid isn't)
          const allDone = steps.length > 0 && steps.every((st) => st.status === 'done');
          return (
            <button key={x.id} type="button" role="tab" className={`bp-tab${allDone ? ' done' : ''}`} aria-selected={tab === x.id} onClick={() => choose(x.id)}>
              {allDone ? '✓ ' : ''}{x.label}<span className="bp-count">{steps.filter((st) => st.status === 'done').length}/{steps.length}</span>
            </button>
          );
        })}
        <button type="button" role="tab" className="bp-tab" aria-selected={tab === 'docs'} onClick={() => choose('docs')}>
          Documents<span className="bp-count">{t.documents.length}</span>
        </button>
      </nav>

      {phase && <PhasePane t={t} reload={reload} phase={phase} canSee={canSee} onOpen={setDrawer} />}
      {tab === 'docs' && <div className="bp-pane">
        {(() => {
          const cur = (t.state === 'OPEN' || isWon(t.state)) ? t.steps.find((s) => s.status === 'now' && canSee(s.n)) : undefined;
          return <NextBanner t={t} now={cur} blocked={cur ? t.next.blocked : null} canAct={(n) => (STEP_EDIT[n] ?? []).some(can)} onOpen={setDrawer} />;
        })()}
        <DocsTab t={t} reload={reload} />
      </div>}

      {can('act_correct.view') && !!t.stepLogs?.length && <Corrections t={t} />}
      {!!t.activityLogs?.length && <div className="bp-activity"><Activity logs={t.activityLogs!.slice(0, 5)} /></div>}

      {drawer != null && <StepDrawer t={t} id={drawer} reload={reload} canSee={canSee} onClose={() => setDrawer(null)} />}
      {dialog === 'nobid' && <NoBidDialog t={t} reload={reload} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && <CancelDialog t={t} reload={reload} onClose={() => setDialog(null)} />}
      {dialog === 'reopen' && (
        <ReasonDialog title={`Reopen ${t.bidNo}`} label="Why is it being reopened?" action="Reopen Bid"
          intro={`The bid goes back to ${current?.title ?? 'the step it was closed at'} and its steps unlock again. The ${t.state === 'NO_BID' ? 'no-bid' : 'cancellation'} stays in the activity log.`}
          onSubmit={async (reason) => { await api(`/tenders/${t.id}/reopen`, { body: { reason } }); announceSaved('Bid Reopened'); reload(); }}
          onClose={() => setDialog(null)} />
      )}
      {dialog === 'delete' && <DeleteBidDialog t={t} onClose={() => setDialog(null)} onDeleted={() => router.replace('/bids')} />}
    </div>
  );
}

/** Admin only: delete a bid and every file on it. The bid number has to be typed to confirm. */
function DeleteBidDialog({ t, onClose, onDeleted }: { t: Tender; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function go() {
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ bidNo: string; files: number }>(`/tenders/${t.id}`, { method: 'DELETE' });
      announceSaved(`Bid ${r.bidNo} deleted with ${r.files} file${r.files === 1 ? '' : 's'}`);
      onDeleted();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Delete this bid?" onClose={onClose}>
      <p style={{ marginTop: 0 }}>This deletes the bid, every step, the supply order and all {t.documents.length} file{t.documents.length === 1 ? '' : 's'} on it. It can&apos;t be undone.</p>
      <div className="field">
        <label htmlFor="del-bid">Type the Bid Number to Confirm:<span className="mono">{t.bidNo}</span></label>
        <input id="del-bid" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </div>
      {err && <div className="alert bad" role="alert">{err}</div>}
      <div className="row end" style={{ marginTop: 12 }}>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn danger" disabled={busy || typed.trim() !== t.bidNo} onClick={go}>{busy ? 'Deleting…' : 'Delete Bid'}</button>
      </div>
    </Dialog>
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

/** One line of key facts: owner (with team), Tech assignee, next meeting, bid closing, documents, quoted price. */
function BidFacts({ t, reload, canSee, onFiles }: { t: Tender; reload: () => void; canSee: (n: number) => boolean; onFiles: () => void }) {
  const { can } = useAuth();
  const now = Date.now();
  const future = (d: string | null | undefined) => !!d && new Date(d).getTime() > now;
  const meeting = t.state !== 'OPEN' ? null
    : future(t.prebidDateTime) && t.prebidHeld !== false ? { label: 'Pre-Bid', at: t.prebidDateTime!, where: t.prebidVenue }
      // TEC: dates only, shown until its last day ends
      : t.tecDateTime && future(new Date(new Date(t.tecDateTo ?? t.tecDateTime).getTime() + 86_400_000).toISOString()) ? { label: 'TEC', at: t.tecDateTime, to: t.tecDateTo ?? t.tecDateTime, where: t.tecVenue } : null;
  const soon = (d: string | null | undefined) => !!d && new Date(d).getTime() - now < 2 * 86_400_000 && new Date(d).getTime() > now;
  const daysLeft = t.bidEndDate ? Math.ceil((new Date(t.bidEndDate).getTime() - now) / 86_400_000) : null;
  const dups = t.documents.filter((d) => d.duplicateOf).length;
  const showTech = !!t.techAssignee || (can('tech_assign.view') && t.state === 'OPEN' && t.currentStep <= 3);
  return (
    <div className="bp-facts" aria-label="Bid facts">
      <div className="bp-f">
        <label>Owner</label>
        <div className="bp-v"><Av name={t.owner?.name} /><b>{t.owner?.name ?? 'Not Set'}</b><OwnerPick t={t} onDone={reload} /><TeamLine t={t} reload={reload} /></div>
      </div>
      {showTech && (
        <div className="bp-f">
          <label>Tech Assignee</label>
          <TechPick t={t} reload={reload} />
        </div>
      )}
      {meeting && (
        <div className="bp-f">
          <label>{meeting.label} Meeting</label>
          <b className={soon(meeting.at) ? 'urgent' : ''}>{'to' in meeting ? fmtRange(meeting.at, meeting.to) : fmtShort(meeting.at)}</b>
          {meeting.where && <small title={meeting.where}>{meeting.where}</small>}
        </div>
      )}
      <div className="bp-f">
        <label>{t.state === 'OPEN' && (daysLeft ?? 0) >= 0 ? 'Bid Closes' : 'Bid Closed'}</label>
        <b className={soon(t.bidEndDate) ? 'urgent' : ''}>{t.bidEndDate ? <>{fmtShort(t.bidEndDate)} <span className="bp-tz">IST</span></> : '—'}</b>
        {t.state === 'OPEN' && daysLeft != null && daysLeft >= 0 ? <small>{daysLeft === 0 ? 'Today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</small>
          : (t.stepLogs ?? []).some((l) => l.field === 'bidEndDate') ? <small>Corrected Deadline</small> : null}
      </div>
      {canSee(4) && t.quotedPrice && (
        <div className="bp-f">
          <label>Quoted Price</label>
          <b>{inr(t.quotedPrice)}</b>
          <small>Commercial Record</small>
        </div>
      )}
      {canSee(4) && t.quotedPrice && t.costPrice && can('costing.view') && (
        <div className="bp-f">
          <label>Bid Margin</label>
          <b><Margin price={t.quotedPrice} cost={t.costPrice} bare /></b>
          <small>Restricted · Cost Access</small>
        </div>
      )}
      <div className="bp-f">
        <label>Documents</label>
        <button type="button" className="linkish" onClick={onFiles} title={t.documents.map((d) => d.title ?? d.fileName).join('\n')}>
          <b>{t.documents.length} file{t.documents.length === 1 ? '' : 's'}</b><Arr up />
        </button>
        {dups > 0 && <small className="urgent">{dups} duplicate{dups === 1 ? '' : 's'} flagged</small>}
      </div>
    </div>
  );
}

/** A small menu that opens under its button and closes on an outside click or Escape. */
function Popover({ label, button, children, className }: { label: string; button: React.ReactNode; children: (close: () => void) => React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="bp-pop-wrap" ref={ref}>
      <button type="button" className={className ?? 'linkish'} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className="bp-pop" role="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

/** Admin (Change owner permission) hands the bid to another owner: pick a name, saved at once. */
function OwnerPick({ t, onDone }: { t: Tender; onDone: () => void }) {
  const { can } = useAuth();
  const people = useEmployees();
  const [error, setError] = useState('');
  if (!can('act_owner.view')) return null;
  async function pick(ownerId: string, close: () => void) {
    setError('');
    try {
      await api(`/tenders/${t.id}/owner`, { method: 'PATCH', body: { ownerId } });
      close();
      announceSaved('Owner Changed');
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Popover label="Change owner" button="Change">
      {(close) => (
        <>
          <div className="bp-pop-h">Change Owner</div>
          {people.filter((p) => p.id !== t.owner?.id).map((p) => (
            <button key={p.id} type="button" role="menuitem" onClick={() => pick(p.id, close)}><Av name={p.name} />{p.name}<small>{p.role.name}</small></button>
          ))}
          {error && <div className="bp-pop-err">{error}</div>}
        </>
      )}
    </Popover>
  );
}

/** Team members (co-workers): same access as the owner within their own role (brief v2, Part D). */
function TeamLine({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const people = useEmployees();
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
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const choices = people.filter((p) => p.id !== (t.owner?.id ?? '') && p.isActive !== false && !ids.includes(p.id));
  return (
    <div className="bp-team">
      <span className="bp-team-l">Team</span>
      {list.length ? <span className="bp-avs">{list.map((c) => <Av key={c.userId} name={c.user.name} />)}</span> : !canEdit && <span className="muted">None</span>}
      {canEdit && (
        <Popover label={list.length ? 'Edit Team' : 'Add Team Member'} className="bp-add" button={<IconPlus className="i" stroke={2} />}>
          {() => (
            <>
              {list.length > 0 && <div className="bp-pop-h">Team</div>}
              {list.map((c) => (
                <div key={c.userId} className="bp-pop-row">
                  <Av name={c.user.name} />{c.user.name}
                  <button type="button" className="px" disabled={busy} title={`Remove ${c.user.name}`} aria-label={`Remove ${c.user.name}`}
                    onClick={() => save(ids.filter((x) => x !== c.userId), `${c.user.name} removed from the team`)}><IconX className="i" stroke={1.8} /></button>
                </div>
              ))}
              <div className="bp-pop-h">Add</div>
              {choices.length ? choices.map((p) => (
                <button key={p.id} type="button" role="menuitem" disabled={busy} onClick={() => save([...ids, p.id], `${p.name} added to the team`)}>
                  <Av name={p.name} />{p.name}<small>{p.role.name}</small>
                </button>
              )) : <div className="bp-pop-empty">No One Else to Add</div>}
              {error && <div className="bp-pop-err">{error}</div>}
            </>
          )}
        </Popover>
      )}
    </div>
  );
}

/** Tech desk assignment (Tech Manager): the engineer who does feasibility and cost price. */
function TechPick({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const people = useEmployees();
  const [error, setError] = useState('');
  const canEdit = can('tech_assign.view') && t.state === 'OPEN' && t.currentStep <= 3;
  const name = t.techAssignee?.name;
  async function pick(userId: string | null, close: () => void) {
    setError('');
    try {
      await api(`/tenders/${t.id}/tech-assignee`, { method: 'PUT', body: { userId } });
      close();
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="bp-v">
      {name ? <><Av name={name} /><b>{name}</b></> : <span className="muted">Not Assigned</span>}
      {canEdit && (
        <Popover label={name ? 'Change Tech Assignee' : 'Assign in Tech'} button={name ? 'Change' : 'Assign'}>
          {(close) => (
            <>
              <div className="bp-pop-h">Assign in Tech</div>
              {people.filter((p) => p.isActive !== false && /tech/i.test(p.role.name)).map((p) => (
                <button key={p.id} type="button" role="menuitem" aria-current={p.id === t.techAssignee?.id} onClick={() => pick(p.id, close)}><Av name={p.name} />{p.name}<small>{p.role.name}</small></button>
              ))}
              {name && <button type="button" role="menuitem" onClick={() => pick(null, close)}>Not Assigned</button>}
              {error && <div className="bp-pop-err">{error}</div>}
            </>
          )}
        </Popover>
      )}
    </div>
  );
}

function Outcome({ t, phases, onTab, onReopen }: { t: Tender; phases: { id: Tab; label: string; steps: { n: number; status: string }[] }[]; onTab: (x: Tab) => void; onReopen?: () => void }) {
  if (t.state === 'OPEN') return null;
  const won = isWon(t.state);
  const title = {
    OPEN: '', WON: 'Tender Won · insideFPV Is L1',
    WON_MATCHED: `Tender won by matching L1${t.matchingOffer?.quantityAwarded ? ` · ${t.matchingOffer.quantityAwarded} units awarded` : ''}`,
    LOST: 'Tender Lost', DISQUALIFIED: 'Disqualified',
    NO_BID: `No-Bid${t.noBidCategory ? ` · ${NO_BID_CATEGORY[t.noBidCategory] ?? t.noBidCategory}` : ''}`,
    CANCELLED: `Cancelled by the buyer${t.cancelledOn ? ` on ${fmtDate(t.cancelledOn)}` : ''}`,
  }[t.state];
  const left = (p: (typeof phases)[number]) => p.steps.filter((s) => s.status !== 'done' && s.status !== 'skipped').length;
  const doneNames = phases.filter((p) => p.steps.length && !left(p)).map((p) => p.label);
  const next = phases.find((p) => left(p) > 0);
  const detail = won
    ? (next ? `${doneNames.length ? `${doneNames.join(', ').replace(/, ([^,]*)$/, ' and $1')} completed. ` : ''}${next.label} has ${left(next)} remaining activit${left(next) === 1 ? 'y' : 'ies'}.` : 'Every stage is complete.')
    : t.state === 'LOST' ? t.lostReason ?? '' : t.state === 'DISQUALIFIED' ? t.disqualifyReason ?? t.lostReason ?? ''
      : t.state === 'NO_BID' ? t.noBidReason ?? '' : t.cancelReason ?? t.lostReason?.replace(/^Cancelled: /, '') ?? '';
  return (
    <div className={`bp-outcome ${won ? 'good' : t.state === 'NO_BID' || t.state === 'CANCELLED' ? 'closed' : 'bad'}`} role="status">
      <span className="bp-oc-i" aria-hidden="true">{won ? '✓' : '×'}</span>
      <div><b>{title}</b>{detail && <p>{detail}</p>}</div>
      {won && next && <button type="button" className="linkish" onClick={() => onTab(next.id)}>View Remaining Activity<Arr /></button>}
      {onReopen && <button type="button" className="btn sm" onClick={onReopen}>Reopen Bid</button>}
    </div>
  );
}


// ───────────── A phase tab: next action, activities table (and the TEC summary on Evaluation) ─────────────

const names = (list: { user: { name: string } }[], others: string[] = []) => [...list.map((a) => a.user.name), ...others].join(', ');

/** What a locked step waits for, in words (no step numbers). */
const AFTER: Record<number, string> = {
  2: 'After Upload', 3: 'After Feasibility', 4: 'After Cost Price', 5: 'After Apply on GeM', 6: 'After Pre-Bid',
  7: 'After TEC Team', 8: 'After TEC', 9: 'After Qualification', 10: 'After Final Prices', 11: 'After Result',
  12: 'After Supply Order', 13: 'After Supply Order', 14: 'After Delivery', 15: 'After ATP', 16: 'After Invoice',
};

/** One short line under an activity's name. */
function rowNote(t: Tender, s: StepRow): string {
  if (s.status === 'locked') return AFTER[s.n] ?? '';
  if (s.status === 'skipped') return 'Not Reached: the Bid Closed First';
  const { sales: tecSales, tech: tecTech } = tecSidesOf(t);
  const openQ = (t.queries ?? []).filter((q) => !q.repliedAt).length;
  const others = t.competitors.filter((c) => !c.isUs).length;
  const us = t.competitors.find((c) => c.isUs);
  switch (s.n) {
    case 1: return `${t.items.length > 1 ? `${t.items.length} items · ` : ''}${t.documents.filter((d) => d.type === 'BID_DOCUMENT').length ? 'Bid Document Uploaded' : 'Bid Document'}`;
    case 2: { const d = t.techDecisions[0]; return d ? `${{ YES: 'Feasible', NO: 'Not Feasible', ON_HOLD: 'On Hold' }[d.decision]} · ${d.decidedBy.name}` : 'Specification Review'; }
    case 3: return 'Restricted Commercial Record';
    case 4: return t.appliedAt ? `Applied ${fmtShort(t.appliedAt, false)}` : 'Tender Submission';
    case 5: return t.prebidHeld === false ? 'No Pre-Bid' : t.prebidAttending === false ? 'Not Attending'
      : t.prebidDateTime ? `${fmtShort(t.prebidDateTime)}${t.prebidAttendees.length ? ` · ${names(t.prebidAttendees, t.prebidOtherAttendees)}` : ''}` : 'Meeting Participation';
    case 6: return `${t.tecDateTime ? `${fmtRange(t.tecDateTime, t.tecDateTo)} · ` : ''}${Number(tecSales) + Number(tecTech)} of 2 sides confirmed`;
    case 7: return others ? `${others} recorded` : 'Who Else Is at the TEC';
    case 8: {
      const docs = t.documents.filter((d) => d.type === 'TEC_DOCUMENT').length;
      const res = t.qualified == null ? '' : t.qualified ? 'insideFPV qualified' : 'insideFPV not qualified';
      return [res, `${docs} TEC file${docs === 1 ? '' : 's'}`, openQ ? `${openQ} open quer${openQ === 1 ? 'y' : 'ies'}` : ''].filter(Boolean).join(' · ');
    }
    case 9: return us?.rank ? `insideFPV L${us.rank}` : t.reverseAuction ? 'Reverse Auction, Then Final Prices' : 'After Bid Closing';
    case 10: return s.status === 'done' ? STATE_LABEL[t.state] : 'Set from L1';
    case 11: return t.supplyOrder ? `${t.supplyOrder.orderNo ?? 'Order'} · deliver by ${fmtDate(t.supplyOrder.deliverBy)}` : 'Supply Order from the Buyer';
    default: return s.done ? `${s.done.by} · ${fmtShort(s.done.at, false)}` : '';
  }
}

/** The Next Action banner. The bid's current step shows on every tab (Documents too). */
function NextBanner({ t, now, blocked, needOrder, canAct, onOpen, onAddOrder }: {
  t: Tender; now: StepRow | undefined; blocked: string | null | undefined; needOrder?: boolean;
  canAct: (n: number) => boolean; onOpen: (id: DrawerId) => void; onAddOrder?: () => void;
}) {
  if (!now && !needOrder) return null;
  const order = t.supplyOrder;
  const isOrderStep = !!now && now.n >= 11;
  return (
    <div className={`bp-next${now && blocked ? ' blocked' : ''}`}>
      <span className="bp-ni" aria-hidden="true">{now && blocked ? '!' : '→'}</span>
      <div className="bp-nt">
        <small>Next Action</small>
        <b>{now ? (ROW_TITLE[now.n] ?? now.title) : 'Supply Order'}</b>
        <span>{now ? (blocked ?? now.who) : 'Sales · enter the buyer’s supply order'}</span>
      </div>
      {now && !isOrderStep && <button type="button" className="btn pri" onClick={() => onOpen(now.n)}>{canAct(now.n) ? 'Open' : 'View'}<Arr /></button>}
      {isOrderStep && order && <Link className="btn pri" href={`/orders/${order.id}`}>Open Order<Arr /></Link>}
      {needOrder && !order && onAddOrder && <button type="button" className="btn pri" onClick={onAddOrder}>Enter Supply Order<Arr /></button>}
    </div>
  );
}

function PhasePane({ t, reload, phase, canSee, onOpen }: {
  t: Tender; reload: () => void; phase: (typeof PHASES)[number]; canSee: (n: number) => boolean; onOpen: (id: DrawerId) => void;
}) {
  const { can } = useAuth();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const rows = t.steps.filter((s) => phase.steps.includes(s.n) && canSee(s.n));
  const done = rows.filter((s) => s.status === 'done' || s.status === 'skipped').length;
  const live = t.state === 'OPEN' || isWon(t.state);
  const canAct = (n: number) => (STEP_EDIT[n] ?? []).some(can);
  const order = t.supplyOrder;
  const orderStep = phase.id === 'order' || phase.id === 'money';
  // Next action: the bid's current step wherever it is (shown on every tab);
  // with none, the first open step on this tab that the user can do
  const cur0 = live ? t.steps.find((s) => s.status === 'now' && canSee(s.n)) : undefined;
  const now = cur0 ?? (live ? rows.find((s) => s.status === 'todo' && canAct(s.n)) : undefined);
  const blocked = cur0 ? t.next.blocked : null;
  const needOrder = phase.id === 'order' && isWon(t.state) && !order && can('supply_orders.edit');

  function act(s: StepRow): React.ReactNode {
    if (s.status === 'locked' || s.status === 'skipped') return <span className="muted">—</span>;
    if (orderStep) {
      if (order) return <Link className="linkish" href={`/orders/${order.id}`}>Open Order<Arr up /></Link>;
      if (s.n === 11 && needOrder) return <button type="button" className="linkish strong" onClick={() => setAdding(true)}>Enter Order<Arr /></button>;
      return <span className="muted">—</span>;
    }
    const mine = (s.status === 'now' || s.status === 'todo') && canAct(s.n) && live;
    return <button type="button" className={`linkish${mine ? ' strong' : ''}`} onClick={() => onOpen(s.n)}>{mine ? <>Open<Arr /></> : <>View<Arr up /></>}</button>;
  }
  /** What clicking anywhere on the row does: the same as its Action link. */
  function rowOpen(s: StepRow): (() => void) | null {
    if (s.status === 'locked' || s.status === 'skipped') return null;
    if (orderStep) {
      if (order) return () => router.push(`/orders/${order.id}`);
      if (s.n === 11 && needOrder) return () => setAdding(true);
      return null;
    }
    return () => onOpen(s.n);
  }
  const assignee = (s: StepRow) => s.done?.by ?? (s.n === 2 || s.n === 3 ? t.techAssignee?.name : s.n <= 9 ? t.owner?.name : null) ?? '—';
  const { sales: tecSales, tech: tecTech } = tecSidesOf(t);
  const us = t.competitors.find((c) => c.isUs);

  const table = (
    <>
      <div className="bp-sh">
        <h2>{phase.title}</h2>
        <div className="bp-prog"><span className="bp-bar"><i style={{ width: `${rows.length ? (done / rows.length) * 100 : 0}%` }} /></span>{done} of {rows.length} completed</div>
      </div>
      <div className="bp-tw">
        <table className="bp-table">
          <colgroup><col /><col className="c-dept" /><col className="c-who" /><col className="c-st" /><col className="c-act" /></colgroup>
          <thead><tr><th>Activity</th><th>Department</th><th>Assignee</th><th>Status</th><th className="r">Action</th></tr></thead>
          <tbody>
            {rows.map((s) => {
              const [st, cls] = (live && splitWait(t, s.n, can)) || (s.status === 'now' && !(canAct(s.n) && live) ? ['In Progress', 'pending'] : STATUS_TEXT[s.status]);
              const cur = !!now && s.n === now.n;
              const open = rowOpen(s);
              return (
                <tr key={s.n} className={`${cur ? 'cur' : ''}${open ? ' click' : ''}`} onClick={open ?? undefined}
                  onKeyDown={open ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); } : undefined} tabIndex={open ? 0 : undefined}>
                  <td>
                    <div className="bp-task">
                      <span className={`bp-ti ${s.status === 'done' ? 'good' : ''}`} aria-hidden="true">{s.status === 'done' ? '✓' : cur ? '◉' : s.status === 'locked' ? '–' : '○'}</span>
                      <div><b>{ROW_TITLE[s.n] ?? s.title}{s.status === 'optional' && <span className="bp-chip">Optional</span>}</b><small>{rowNote(t, s)}</small></div>
                    </div>
                  </td>
                  <td className="sec">{DEPT[s.n] ?? s.who}</td>
                  <td className="sec">{assignee(s)}</td>
                  <td><span className={`bp-st ${s.status === 'locked' ? '' : cls}`}><i />{st}</span></td>
                  <td className="r" onClick={(e) => e.stopPropagation()}>{act(s)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );

  return (
    <div className="bp-pane">
      <NextBanner t={t} now={now} blocked={blocked} needOrder={needOrder} canAct={canAct} onOpen={onOpen} onAddOrder={() => setAdding(true)} />

      {phase.id === 'eval' ? (
        <div className="bp-ev">
          <div>
            {table}
          </div>
          <aside className="bp-side">
            <h3>TEC Meeting</h3>
            <div className="bp-kv"><span>Dates</span><b>{t.tecDateTime ? fmtRange(t.tecDateTime, t.tecDateTo) : 'Not Set'}</b></div>
            <div className="bp-kv"><span>Place</span><b>{t.tecVenue ?? '—'}</b></div>
            {can('tec_team.view') && <div className="bp-kv"><span>Project Manager</span><b>{t.projectManager?.name ?? '—'}</b></div>}
            <div className="bp-kv"><span>Sales</span><span className={`bp-st ${tecSales ? 'good' : 'pending'}`}><i />{tecSales ? 'Confirmed' : 'Pending'}</span></div>
            <div className="bp-kv"><span>Tech</span><span className={`bp-st ${tecTech ? 'good' : 'pending'}`}><i />{tecTech ? 'Confirmed' : 'Pending'}</span></div>
            <h3 className="bp-side-h2">Outcome</h3>
            <div className="bp-kv"><span>Qualification</span><b>{t.qualified == null ? 'Pending' : t.qualified ? 'Qualified' : 'Not Qualified'}</b></div>
            <div className="bp-kv"><span>Rank</span><b>{us?.rank ? `L${us.rank}` : 'Pending'}</b></div>
            <div className="bp-kv"><span>Result</span><b>{t.steps[9]?.status === 'done' ? STATE_LABEL[t.state] : 'Pending'}</b></div>
          </aside>
        </div>
      ) : table}

      {orderStep && order && (
        <dl className="facts bp-order">
          <Fact t="Order no." v={<span className="mono">{order.orderNo}</span>} />
          <Fact t="Order date" v={fmtDate(order.orderDate)} />
          <Fact t="Deliver at site by" v={`${fmtDate(order.deliverBy)} (${order.daysToDeliver} days)`} />
          <Fact t="Delivery place" v={[order.deliveryCity, order.deliveryState].filter(Boolean).join(', ')} />
        </dl>
      )}
      {adding && (
        <AddOrderDialog tenderId={t.id} bids={[{ id: t.id, bidNo: t.bidNo, customerName: t.customerName, customerAddress: t.customerAddress, itemCategory: t.itemCategory, quantity: t.quantity }]}
          onClose={() => setAdding(false)} onSaved={(oid) => { setAdding(false); reload(); router.push(`/orders/${oid}`); }} />
      )}
    </div>
  );
}

// ───────────── The drawer: one activity's form, or what was entered ─────────────

function StepDrawer({ t, id, reload, canSee, onClose }: { t: Tender; id: DrawerId; reload: () => void; canSee: (n: number) => boolean; onClose: () => void }) {
  const { can } = useAuth();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    // Saved: close the drawer (the "Saved" message stays on screen; the activity list shows the new status)
    const done = () => onClose();
    window.addEventListener('step-done', done);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => { window.removeEventListener('keydown', esc); window.removeEventListener('step-done', done); document.body.style.overflow = prev; };
  }, [onClose]);
  const s = typeof id === 'number' ? t.steps[id - 1] : undefined;
  const phase = typeof id === 'number' ? PHASES.find((x) => x.steps.includes(id)) : PHASES[1];
  const title = typeof id === 'number' ? (ROW_TITLE[id] ?? s?.title ?? '') : id === 'queries' ? 'Clarification Queries' : 'TEC Documents';
  const [st, cls] = s ? (splitWait(t, s.n, can) ?? STATUS_TEXT[s.status]) : ['', ''];
  const admin = can('act_correct.view');
  return (
    <div className="bp-ov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className={`bp-drawer${typeof id === 'number' && WIDE.has(id) ? ' wide' : ''}${typeof id === 'number' && WIDER.has(id) ? ' wider' : ''}${typeof id === 'number' && MID.has(id) ? ' mid' : ''}`} role="dialog" aria-modal="true" aria-labelledby="bp-dt">
        <header className="bp-dh">
          <div>
            <div className="bp-eyebrow">{phase?.label ?? 'Bid'}{s ? ` · ${DEPT[s.n] ?? s.who}` : ''}</div>
            <h2 id="bp-dt">{title}</h2>
            {s && <div className="bp-dsub"><span className={`bp-st ${cls}`}><i />{st}</span>{s.done && <span className="muted">{s.done.by} · {fmtDateTime(s.done.at)}</span>}</div>}
          </div>
          <div className="bp-dh-act">
            {/* A form's Save button moves here (Footer), so it is always visible */}
            <div className="bp-dh-slot" />
            {id === 1 && t.state === 'OPEN' && t.currentStep === 1 && can('bid_upload.edit') && (
              <Link className="btn pri" href={`/tenders/new?id=${t.id}`}>Check Details and Send to Tech<Arr /></Link>
            )}
            <button ref={closeRef} type="button" className="bp-x" aria-label="Close" onClick={onClose}><IconX className="i" stroke={2} /></button>
          </div>
        </header>
        <div className="bp-db">
          {s && admin && canCorrectStep(s.n) && (s.status === 'done' || s.status === 'closed') && t.state !== 'NO_BID' && t.state !== 'CANCELLED' && !(s.n === 5 && prebidChangeable(t, can)) && <div className="bp-correct"><CorrectStep tender={t} step={s.n} onDone={reload} /></div>}
          {typeof id === 'number' ? <StepBody t={t} n={id} reload={reload} canSee={canSee} /> : id === 'queries' ? <QueriesCard t={t} reload={reload} /> : <TecDocs t={t} reload={reload} />}
        </div>
        <footer className="bp-df">
          {s?.status === 'done' && !(admin && canCorrectStep(s.n))
            ? <><span className="hint bp-ro">Completed Record · Read-Only</span><button type="button" className="btn pri" onClick={onClose}>Done</button></>
            : <button type="button" className="btn" onClick={onClose}>Close</button>}
        </footer>
      </section>
    </div>
  );
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function under100(n: number): string { return n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`; }
function under1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} hundred` : '', r ? under100(r) : ''].filter(Boolean).join(' and ');
}
/** Rupees in words, Indian system: 1,23,45,678 = one crore twenty-three lakh forty-five thousand six hundred and seventy-eight rupees */
function rupeesInWords(value: number): string {
  let n = Math.round(Math.abs(value));
  if (!n) return 'Zero rupees';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${crore >= 1000 ? rupeesInWords(crore).replace(/ rupees$/, '').toLowerCase() : under1000(crore)} crore`);
  if (lakh) parts.push(`${under100(lakh)} lakh`);
  if (thousand) parts.push(`${under100(thousand)} thousand`);
  if (n) parts.push((parts.length && n < 100 ? 'and ' : '') + under1000(n));
  const w = `${parts.join(' ')} rupees`;
  return w[0]!.toUpperCase() + w.slice(1);
}

/** Step 3 once recorded (inside the drawer): the amount, in words, and who recorded it with any later changes. */
function CostRecord({ t }: { t: Tender }) {
  const [hist, setHist] = useState(false);
  const [copied, setCopied] = useState(false);
  const s = t.steps[2];
  const amount = Number(t.costPrice);
  const changes = (t.stepLogs ?? []).filter((l) => l.step === 3);
  const copy = () => {
    void navigator.clipboard?.writeText(String(amount)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined);
  };
  return (
    <div className="card rc-card">
      <div className="rc-b">
        <small className="rc-lbl">Cost Price</small>
        <div className="rc-amt">
          <b>{inr(amount)}</b>
          <button type="button" className="rc-copy" onClick={copy} aria-label="Copy amount" title={copied ? 'Copied' : 'Copy amount'}>
            {copied ? <IconCircleCheck stroke={1.8} /> : <IconCopy stroke={1.8} />}
          </button>
        </div>
        <p className="rc-words">{rupeesInWords(amount)}</p>
      </div>
      {s?.done && (
        <div className="rc-f">
          <button type="button" className="rc-fh" onClick={() => setHist(!hist)} aria-expanded={hist}>
            <IconHistory className="rc-fi" stroke={1.7} aria-hidden="true" />
            <span><span className="muted">Recorded by </span><b>{s.done.by}</b><small>{fmtDateTime(s.done.at)}</small></span>
            <IconChevronDown className={`rc-chev${hist ? ' up' : ''}`} stroke={1.8} aria-hidden="true" />
          </button>
          {hist && (
            <ul className="rc-hist">
              {changes.length ? changes.map((l) => (
                <li key={l.id}>
                  <s className="muted">{showValue(l.field ?? '', l.oldValue)}</s> → <b>{showValue(l.field ?? '', l.newValue)}</b>
                  <small>{l.byUser.name} · {fmtShort(l.at)}{l.reason ? ` · “${l.reason}”` : ''}</small>
                </li>
              )) : <li className="muted">No changes since it was recorded.</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Sales can change the pre-bid until the bid closes (or while the flow waits on it). */
function prebidChangeable(t: Tender, can: (p: string) => boolean): boolean {
  const beforeClose = !t.bidEndDate || new Date() < new Date(t.bidEndDate);
  return t.state === 'OPEN' && (beforeClose || t.currentStep === 5) && can('prebid.edit');
}

/** A small calendar with a status badge (no meeting, attending, not attending, pending). */
function CalBadge({ badge }: { badge: 'minus' | 'check' | 'cross' | 'dot' }) {
  const fill = { minus: '#2B2F36', check: '#1E7A4F', cross: '#B42318', dot: '#B45309' }[badge];
  return (
    <svg className="pb-cal" width="46" height="44" viewBox="0 0 46 44" aria-hidden="true">
      <rect x="2" y="6" width="34" height="32" rx="6" fill="#FFF" stroke="#E3E5E9" />
      <path d="M2 12a6 6 0 0 1 6-6h22a6 6 0 0 1 6 6v4H2z" fill="#E5484D" />
      <rect x="9" y="2" width="3.5" height="9" rx="1.75" fill="#9AA0A8" /><rect x="25.5" y="2" width="3.5" height="9" rx="1.75" fill="#9AA0A8" />
      {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={7 + c * 6.5} y={20 + r * 5.5} width="4" height="3.2" rx="1" fill="#D5D8DD" />))}
      <circle cx="35" cy="33" r="9.5" fill={fill} stroke="#FFF" strokeWidth="2" />
      {badge === 'minus' && <path d="M30.5 33h9" stroke="#FFF" strokeWidth="2.2" strokeLinecap="round" />}
      {badge === 'check' && <path d="M30.8 33.2l2.9 2.9 5-5.3" stroke="#FFF" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
      {badge === 'cross' && <path d="M31.6 29.6l6.8 6.8M38.4 29.6l-6.8 6.8" stroke="#FFF" strokeWidth="2.2" strokeLinecap="round" />}
      {badge === 'dot' && <circle cx="35" cy="33" r="2.6" fill="#FFF" />}
    </svg>
  );
}

/** Step 5 once recorded: the decision, date and place, who attends, the MOM, and who recorded it. */
function PrebidRecord({ t, change, momEdit, reload }: { t: Tender; change: React.ReactNode; momEdit: boolean; reload: () => void }) {
  const s = t.steps[4];
  const [hist, setHist] = useState(false);
  const kind = t.prebidHeld === false ? 'none' : t.prebidAttending === true ? 'yes' : t.prebidAttending === false ? 'no' : 'open';
  const title = { none: 'No Meeting for This Bid', yes: 'We Are Attending', no: 'Not Attending', open: 'Pre-Bid Meeting' }[kind];
  const at = t.prebidDateTime ? new Date(t.prebidDateTime) : null;
  const month = at ? at.toLocaleString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' }).toUpperCase() : '';
  const day = at ? at.toLocaleString('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' }) : '';
  const people = [...t.prebidAttendees.map((a) => a.user.name), ...(t.prebidOtherAttendees ?? [])];
  const mom = t.documents.filter((d) => d.type === 'PREBID_MOM');
  const changes = (t.stepLogs ?? []).filter((l) => l.step === 5);
  return (
    <div className="card pbx">
      <div className="pbx-top">
        {kind === 'none' || !at ? <CalBadge badge={kind === 'none' ? 'minus' : 'dot'} /> : (
          <div className={`pbx-date ${kind}`} aria-hidden="true"><small>{month}</small><b>{day}</b></div>
        )}
        <div className="pbx-main">
          <b>{title}</b>
          {kind === 'none' ? <small>No action required from Sales.</small> : (
            <small>
              {at ? fmtDateTime(t.prebidDateTime) : 'Date not set'}
              {t.prebidVenue && <><span className="pbx-sep" /><IconMapPin size={15} stroke={1.7} />{t.prebidVenue}</>}
            </small>
          )}
        </div>
        {kind === 'yes' && (
          <div className="pbx-who">
            <small>{people.length === 1 ? 'Sales Attendee' : 'Sales Attendees'}</small>
            <div>{people.length ? people.map((n) => <span key={n} className="pbx-person"><Av name={n} />{n}</span>) : '—'}</div>
          </div>
        )}
        {kind === 'no' && t.prebidSkipReason && (
          <div className="pbx-who"><small>Reason</small><div className="pbx-reason">{t.prebidSkipReason}</div></div>
        )}
        <div className="pbx-act">{change}</div>
      </div>

      {kind === 'yes' && <PrebidMom t={t} editable={momEdit} reload={reload} files={mom.length > 0 ? <DocList tender={t} docs={mom} canRemove={momEdit} onChanged={reload} /> : null} />}

      <div className="pbx-foot">
        <button type="button" className="pbx-fh" onClick={() => setHist(!hist)} aria-expanded={hist}>
          <IconHistory size={18} stroke={1.7} aria-hidden="true" />
          <span>{s?.done ? <>Recorded by <b>{s.done.by}</b> · {fmtDateTime(s.done.at)}</> : 'Not finished yet'}</span>
          <em>Activity</em><IconChevronDown className={`rc-chev${hist ? ' up' : ''}`} stroke={1.8} aria-hidden="true" />
        </button>
        {hist && (
          <ul className="rc-hist">
            {changes.length ? changes.map((l) => (
              <li key={l.id}>
                <b>{fieldLabel(l.field ?? '')}</b>: <s className="muted">{showValue(l.field ?? '', l.oldValue)}</s> → <b>{showValue(l.field ?? '', l.newValue)}</b>
                <small>{l.byUser.name} · {fmtShort(l.at)}{l.reason ? ` · “${l.reason}”` : ''}</small>
              </li>
            )) : <li className="muted">No changes since it was recorded.</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The MOM section of the Pre-Bid card: the minutes in a grey box, with Edit MOM. */
function PrebidMom({ t, editable, reload, files }: { t: Tender; editable: boolean; reload: () => void; files: React.ReactNode }) {
  const saved = t.prebidMinutes ?? '';
  const [editing, setEditing] = useState(!saved && editable);
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setError('');
    try {
      await api(`/tenders/${t.id}/prebid-minutes`, { method: 'PUT', body: { minutes: text } });
      announceSaved('MOM Saved');
      setEditing(false);
      reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const missing = !saved.trim() && !files;
  return (
    <div className="pbx-mom">
      <div className="pbx-mom-h">
        <IconFileText size={20} stroke={1.7} className="pbx-mom-i" aria-hidden="true" />
        <b>Minutes of the Meeting (MOM){missing && <span className="req-star">*</span>}</b>
        {editable && !editing && <button type="button" className="btn sm pbx-outline" onClick={() => { setText(saved); setEditing(true); }}><IconPencil className="i" stroke={1.8} /> {saved ? 'Edit MOM' : 'Add MOM'}</button>}
      </div>
      {editing ? (
        <div className="mom-edit">
          <textarea rows={5} value={text} maxLength={10000} onChange={(e) => setText(e.target.value)} aria-label="Minutes of the pre-bid meeting"
            placeholder="What was discussed and agreed at the pre-bid: clarifications, changes, points to follow up…" />
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            {error && <span className="hint" style={{ color: 'var(--bad)', marginRight: 'auto' }}>{error}</span>}
            {saved && <button type="button" className="btn ghost sm" onClick={() => { setEditing(false); setError(''); }}>Cancel</button>}
            <button type="button" className="btn pri sm" disabled={busy || !text.trim() || text.trim() === saved.trim()} onClick={save}>{busy ? 'Saving…' : 'Save MOM'}</button>
          </div>
        </div>
      ) : saved ? <div className="pbx-mom-text">{saved}</div>
        : <div className="pbx-mom-text muted">{missing ? 'Not filled yet. The pre-bid step finishes once the MOM is in.' : 'See the attached file.'}</div>}
      {files && <div style={{ marginTop: 10 }}>{files}</div>}
    </div>
  );
}

function TecDocs({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const edit = t.state === 'OPEN' && t.currentStep >= 6 && t.currentStep <= 9 && (can('tec_team.edit') || can('tec_outcome.edit'));
  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>The official TEC qualification or disqualification document from the buyer (also minutes, comparison sheets). The result can be saved without it; the reverse auction opens once one is attached.</p>
      {edit && <div style={{ marginBottom: 10 }}><DocUploader tender={t} type="TEC_DOCUMENT" label="Choose files or drag and drop" onDone={reload} /></div>}
      <DocList tender={t} docs={t.documents.filter((d) => d.type === 'TEC_DOCUMENT')} empty="No TEC documents attached." canRemove={edit} onChanged={reload} />
    </>
  );
}

function StepBody({ t, n, reload, canSee }: { t: Tender; n: number; reload: () => void; canSee: (n: number) => boolean }) {
  const { can } = useAuth();
  const open = t.state === 'OPEN';
  const at = (k: number) => open && t.currentStep === k;
  const others = t.competitors.filter((c) => !c.isUs);
  const [tecEdit, setTecEdit] = useState(false); // step 8: editing a saved TEC result
  switch (n) {
    case 1: {
      const spec = t.documents.filter((d) => d.type === 'TECH_SPEC' || d.type === 'BID_DOCUMENT' || d.type === 'OTHER');
      return (
        <>
          <dl className="facts">
            <Fact t="Bid no." v={<span className="mono">{t.bidNo}</span>} />
            <Fact t="Bid Submission Deadline" v={fmtDateTime(t.bidEndDate)} />
            <Fact t="Item" v={t.itemCategory} />
            <Fact t="Quantity" v={t.quantity} />
            {canSee(1) && can('bid_upload.view') && (
              <>
                <Fact t="Customer" v={t.customer ? <Link href={`/customers?id=${t.customer.id}`}>{t.customerName}</Link> : t.customerName} />
                <Fact t="Address" v={t.customerAddress} />
                <Fact t="EMD" v={inr(t.emdAmount)} />
                <Fact t="Delivery time" v={t.deliveryDays ? `${t.deliveryDays} day${t.deliveryDays === 1 ? '' : 's'}` : null} />
                <Fact t="ePBG" v={t.epbgPercent ? `${Number(t.epbgPercent)}% for ${t.epbgDuration ?? '—'} months` : '—'} />
                <Fact t="Reverse auction" v={t.reverseAuction == null ? null : t.reverseAuction ? 'Yes' : 'No'} />
                <Fact t="Bid Live Date and Time" v={fmtDateTime(t.bidOpeningAt)} />
                <Fact t="Bid Publish Date" v={fmtDate(t.bidReleaseDate)} />
              </>
            )}
          </dl>
          <SpecsCard t={t} reload={reload} />
          <div style={{ marginTop: 14 }}><DocList tender={t} docs={spec} empty="No documents" /></div>
          {can('bid_upload.view') && <div style={{ marginTop: 16 }}><CorrigendaCard t={t} reload={reload} /></div>}
        </>
      );
    }
    case 2:
      return at(2) && can('tech_review.edit') ? <><SpecsCard t={t} reload={reload} /><ReviewForm tender={t} onDone={reload} /></> : (
        <>
          <Feasibility t={t} reload={reload} />
          <SpecsCard t={t} reload={reload} />
          {!t.techDecisions.length && <Waiting t={t} n={2} who="Tech" />}
        </>
      );
    case 3:
      return at(3) && can('costing.edit') ? <CostForm tender={t} onDone={reload} /> : t.costPrice ? (
        <>
          <CostRecord t={t} />
          {t.items.length > 1 && <div style={{ marginTop: 14 }}><ItemsTable t={t} /></div>}
          {t.bomItems.length > 0 && (
            <div className="tw" style={{ marginTop: 12 }}>
              <table>
                <thead><tr><th>Item</th><th>Manufacturer / Brand</th><th className="num">Qty</th></tr></thead>
                <tbody>{t.bomItems.map((b, i) => <tr key={i}><td>{b.description}</td><td>{b.make ?? '—'}</td><td className="num">{b.quantity}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      ) : <Waiting t={t} n={3} who="Tech" />;
    case 4:
      return at(4) && can('apply.edit') ? <ApplyForm tender={t} onDone={reload} /> : t.appliedAt ? (() => {
        const more = can('apply.edit') && open && t.currentStep <= 9;
        const sub = t.documents.filter((d) => d.type === 'BID_SUBMISSION');
        return (
          <>
            <div className="ap-layout"><div>
            <div className="ap-panel">
              <div className="ap-ph">
                <div><h3>Application Documents</h3><p>{more ? 'More can be added until final bidding.' : 'As submitted on GeM.'}</p></div>
                <span className="muted" style={{ fontSize: 12 }}>{sub.length} file{sub.length === 1 ? '' : 's'}</span>
              </div>
              <DocList tender={t} docs={sub} empty="No application documents" canRemove={more} onChanged={reload} />
              {more && <div style={{ marginTop: 10 }}><DocUploader tender={t} type="BID_SUBMISSION" label="Choose files or drag and drop" onDone={reload} /></div>}
            </div>
            <CompanyDocsOnBid t={t} editable={can('apply.edit') && open && t.currentStep >= 4 && t.currentStep <= 9} panel />
            </div>
            <aside className="ap-panel ap-sum">
              <div className="ap-ph"><h3>Application Summary</h3><span className="bp-st good"><i />Applied {fmtDateTime(t.appliedAt)}</span></div>
              <div className="ap-big"><span className="muted">Quoted Price</span><b>{t.quotedPrice ? inr(t.quotedPrice) : '—'}</b>
                {t.quantity && t.quotedPrice ? <small>{inr(Math.round(Number(t.quotedPrice) / t.quantity))} per unit</small> : null}<Margin price={t.quotedPrice} cost={t.costPrice} /></div>
              <div className="ap-stat"><span className="muted">Application Documents</span><b>{sub.length}</b></div>
              <div className="ap-stat"><span className="muted">EMD</span><b>{t.emdExempt ? 'Exempt (DPIIT Startup)' : inr(t.emdAmount)}</b></div>
              {t.items.length > 0 && <div style={{ marginTop: 12 }}><ItemsTable t={t} /></div>}
            </aside>
            </div>
          </>
        );
      })() : <Waiting t={t} n={4} who="Sales" />;
    case 5: {
      const momEdit = open && t.currentStep <= 9 && can('prebid.edit');
      return (
        <Editable canEdit={prebidChangeable(t, can)} hasValue={t.prebidHeld != null || t.prebidAttending != null} changeClass="btn pri"
          form={<PrebidForm tender={t} onDone={reload} />}
          summary={(change) => <PrebidRecord t={t} change={change} momEdit={momEdit} reload={reload} />} />
      );
    }
    case 6: {
      const tecSteps = open && (t.currentStep === 6 || t.currentStep === 7);
      const tecSales = t.tecAttendees.filter((a) => a.side === 'SALES');
      const tecTech = t.tecAttendees.filter((a) => a.side === 'TECH');
      return (
        <>
          <dl className="facts" style={{ marginBottom: 14 }}>
            <Fact t="TEC dates" v={fmtRange(t.tecDateTime, t.tecDateTo)} />
            <Fact t="TEC place" v={t.tecVenue} />
            {can('tec_team.view') && <Fact t="Project manager" v={t.projectManager?.name} />}
            {can('tec_team.view') && <Fact t="Attending from Sales" v={names(tecSales, t.tecOtherSales)} />}
            <Fact t="Attending from Tech" v={names(tecTech, t.tecOtherTech)} />
          </dl>
          <EntryPassTable tenderId={t.id} people={t.tecAttendees.map((a) => ({ userId: a.user.id, name: a.user.name, side: a.side === 'TECH' ? 'Tech' : 'Sales', status: t.entryPass?.[a.user.id] ?? 'MISSING' }))} />
          {tecSteps && (can('tec_team.edit') || can('tec_tech.edit')) && (
            <div className="subcard">
              <Editable canEdit hasValue={can('tec_team.edit') ? !!t.tecDateTime && !!t.projectManager && tecSales.length + t.tecOtherSales.length > 0 : tecTech.length + t.tecOtherTech.length > 0}
                form={<TecTeamForm tender={t} onDone={reload} sales={can('tec_team.edit')} tech={can('tec_tech.edit')} />} summary={null} changeLabel="Edit TEC team" />
            </div>
          )}
          {!tecSteps && t.steps[5]!.status !== 'done' && <Waiting t={t} n={6} who="Sales and Tech" />}
        </>
      );
    }
    case 7:
      return (
        <Editable canEdit={open && can('tec_competitors.edit')} hasValue={others.length > 0}
          form={<CompetitorsForm tender={t} onDone={reload} />}
          changeLabel="Edit competitors"
          summary={others.length ? (
            <section className="bp-sec">
              <h3>{others.length} competitor{others.length === 1 ? '' : 's'} at the TEC</h3>
              <div className="bp-tw">
                <table className="bp-table">
                  <thead><tr><th>Company</th><th className="r">Profile</th></tr></thead>
                  <tbody>
                    {others.map((c) => (
                      <tr key={c.competitorId}>
                        <td><div className="bp-task"><Av name={c.competitor.name} /><b>{c.competitor.name}</b></div></td>
                        <td className="r"><Link className="linkish" href={`/competitors?id=${c.competitorId}`}>View<Arr up /></Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : <Waiting t={t} n={7} who="Sales" />} />
      );
    case 8: {
      const tecDocs = t.documents.filter((d) => d.type === 'TEC_DOCUMENT');
      const qualCount = (t.qualified ? 1 : 0) + others.filter((c) => c.qualified).length;
      const openQs = (t.queries ?? []).filter((q) => !q.repliedAt).length;
      const raReady = t.qualified === true && tecDocs.length > 0;
      const canEditTec = open && can('tec_outcome.edit') && !t.representation && t.qualified != null && (t.currentStep === 8 || t.currentStep === 9);
      const form = at(8) && can('tec_outcome.edit') && !t.next.blocked && !t.representation && t.qualified == null;
      return (
        <>
          {!form && t.qualified != null && (
            <div className="so-metrics tq-metrics">
              <div><label>insideFPV result</label><strong className="sm" style={{ color: t.qualified ? '#287553' : '#B63743' }}>{t.qualified ? 'Qualified' : 'Not Qualified'}</strong><small>Technical Evaluation</small></div>
              <div><label>Qualified Bidders</label><strong className="sm">{qualCount} / {others.length + 1}</strong><small>Including insideFPV</small></div>
              <div><label>TEC Documents</label><strong className="sm">{tecDocs.length}</strong><small>{tecDocs.length ? 'Files Attached' : 'None Yet'}</small></div>
              <div><label>Open Clarifications</label><strong className="sm">{openQs}</strong><small>{(t.queries ?? []).length} total quer{(t.queries ?? []).length === 1 ? 'y' : 'ies'}</small></div>
            </div>
          )}
          <div className="tq-layout">
            <section className="ap-panel">
              {tecEdit && <Dialog title="Edit TEC result" wide onClose={() => setTecEdit(false)}><QualificationForm tender={t} onDone={() => { setTecEdit(false); reload(); }} /></Dialog>}
              {form ? <QualificationForm tender={t} onDone={reload} /> : t.qualified != null ? (
                <>
                  <div className="ap-ph"><div><h3>TEC Result</h3><p>Recorded technical evaluation outcome.</p></div>
                    {canEditTec && <button type="button" className="btn sm" onClick={() => setTecEdit(true)}><IconPencil className="i" stroke={1.8} /> Edit</button>}</div>
                  <div className="bp-tw">
                    <table className="bp-table">
                      <thead><tr><th>Bidder</th><th>Technical Result</th></tr></thead>
                      <tbody>
                        <tr>
                          <td><div className="bp-task"><Av name="inside FPV" /><b>insideFPV<span className="bp-chip">Us</span></b></div></td>
                          <td>
                            <span className={`bp-st ${t.qualified ? 'good' : 'bad'}`}><i />{t.qualified ? 'Qualified' : 'Not Qualified'}</span>
                            {t.qualified === false && t.disqualifyReason && <small className="bp-why">{t.disqualifyReason}</small>}
                          </td>
                        </tr>
                        {others.map((c) => (
                          <tr key={c.competitorId}>
                            <td><div className="bp-task"><Av name={c.competitor.name} /><Link className="bp-name" href={`/competitors?id=${c.competitorId}`}>{c.competitor.name}</Link></div></td>
                            <td><span className={`bp-st ${c.qualified ? 'good' : c.qualified === false ? 'bad' : ''}`}><i />{c.qualified ? 'Qualified' : c.qualified === false ? 'Not Qualified' : 'Not Recorded'}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : <Waiting t={t} n={8} who="Sales" />}
              <RepresentationCard t={t} reload={reload} />
            </section>
            {(can('tec_team.view') || can('tec_outcome.view')) && (
              <section className="ap-panel">
                <div className="ap-ph">
                  <h3>TEC Documents</h3>
                  <span className={`bp-pill ${tecDocs.length ? 'good' : 'warn'}`}>{tecDocs.length ? '✓ Attached' : 'Required Before RA'}</span>
                </div>
                <TecDocs t={t} reload={reload} />
                {t.qualified != null && (
                  <div className={`tq-note${raReady ? ' ok' : ''}`}>
                    {t.qualified === false ? 'insideFPV is not qualified. The reverse auction stays locked.'
                      : raReady ? 'TEC document attached. The reverse auction can open (subject to the bid timeline).'
                        : 'TEC result is saved. Attach at least one TEC document to open the reverse auction.'}
                  </div>
                )}
              </section>
            )}
          </div>
          <section className="ap-panel"><QueriesCard t={t} reload={reload} panel /></section>
          {t.qualified != null && <div className="tq-foot"><span className={`bp-st ${raReady ? 'good' : 'pending'}`}><i />{raReady ? 'Document Requirement Met' : 'Reverse Auction Locked'}</span></div>}
        </>
      );
    }
    case 9: {
      const ranked = [...t.competitors].filter((c) => c.rank != null || c.finalPrice != null).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
      const us = t.competitors.find((c) => c.isUs);
      return (
        <>
          {at(9) && can('final_prices.edit') && !t.next.blocked ? <FinalForm tender={t} onDone={reload} /> : ranked.length ? (
            <div className="tw">
              <table>
                <thead><tr><th>Rank</th><th>Bidder</th><th className="num">Final Price</th><th className="num">Gap to Us</th></tr></thead>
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
          <RaCard t={t} reload={reload} />
        </>
      );
    }
    case 10:
      return (
        <>
          {t.steps[9]!.status === 'done'
            ? <p style={{ marginTop: 0 }}><span className={STATE_PILL[t.state]}>{STATE_LABEL[t.state]}</span> {t.state === 'WON_MATCHED' ? 'Won by matching L1 under purchase preference.' : 'Decided automatically from L1.'}</p>
            : <p className="muted" style={{ marginTop: 0 }}>Set automatically when the final prices are saved: won if insideFPV is L1. As L2/L3 with MSE or Make in India preference, a matching offer can still win part of the quantity.</p>}
          <MatchingOfferCard t={t} reload={reload} />
        </>
      );
    default:
      return null;
  }
}

function Waiting({ t, n, who }: { t: Tender; n: number; who: string }) {
  const s = t.steps[n - 1]!;
  if (s.status === 'locked') return <p className="muted" style={{ margin: 0 }}>{AFTER[n] ?? 'Locked'}</p>;
  if (s.status === 'skipped') return <p className="muted" style={{ margin: 0 }}>Not reached: the bid closed before this step.</p>;
  if (s.status === 'now' && t.next.blocked) return <div className="alert warn">{t.next.blocked}</div>;
  if (s.status === 'now') return <p className="muted" style={{ margin: 0 }}>Waiting for {who}.</p>;
  return null;
}

/** Shows the form when it's this user's turn; otherwise what was entered. "Change" reopens an editable form. */
function Editable(props: { canEdit: boolean; form: React.ReactNode; summary: React.ReactNode | ((change: React.ReactNode) => React.ReactNode); hasValue: boolean; changeLabel?: string; changeClass?: string }) {
  const [editing, setEditing] = useState(false);
  // Close the "Change" form once it's saved (the summary above shows the new values)
  useEffect(() => {
    const close = () => setEditing(false);
    window.addEventListener('step-saved', close);
    return () => window.removeEventListener('step-saved', close);
  }, []);
  // First entry: the form in place. Changing what is saved: a pop-up over the step, the saved values stay visible
  if (props.canEdit && !props.hasValue) return <>{props.form}</>;
  const changeBtn = props.canEdit && props.hasValue
    ? <button type="button" className={props.changeClass ?? 'btn sm'} onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> {props.changeLabel ?? 'Change'}</button> : null;
  // A summary that places the Change button itself (inside its card)
  if (typeof props.summary === 'function') {
    return (
      <>
        {props.summary(changeBtn)}
        {props.canEdit && editing && <Dialog title={props.changeLabel ?? 'Change'} wide onClose={() => setEditing(false)}>{props.form}</Dialog>}
      </>
    );
  }
  return (
    <>
      {props.summary}
      {changeBtn && <div className="bp-actions">{changeBtn}</div>}
      {props.canEdit && editing && <Dialog title={props.changeLabel ?? 'Change'} wide onClose={() => setEditing(false)}>{props.form}</Dialog>}
    </>
  );
}

/**
 * Step 2 record: Tech's final decision, how many spec requirements are met, who verified it and when,
 * then the requirements table. Earlier decisions (e.g. On hold before Yes) are listed under it.
 */
function Feasibility({ t, reload }: { t: Tender; reload: () => void }) {
  const { can } = useAuth();
  const [editing, setEditing] = useState(false);
  // Tech can change a Yes until the bid is applied on GeM
  const canEdit = t.state === 'OPEN' && (t.currentStep === 3 || t.currentStep === 4) && can('tech_review.edit');
  const [d, ...earlier] = t.techDecisions; // newest first
  if (!d) return null;
  const look = {
    YES: ['Feasible', 'good', <IconCircleCheck key="i" size={15} stroke={1.8} />],
    NO: ['Not Feasible', 'bad', <IconCircleX key="i" size={15} stroke={1.8} />],
    ON_HOLD: ['On Hold', 'warn', <IconAlertTriangle key="i" size={15} stroke={1.8} />],
  } as const;
  const time = (iso: string) => fmtDateTime(iso).replace(/^.*?(\d{1,2}:\d{2}.*)$/, '$1');
  return (
    <>
      <div className="so-metrics fs-metrics">
        <div>
          <label>Final decision{canEdit && <button type="button" className="btn ghost sm fs-edit" onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> Edit</button>}</label>
          {d ? <span className={`fs-pill ${look[d.decision][1]}`}>{look[d.decision][2]}{look[d.decision][0]}</span> : <strong className="sm">—</strong>}
          {d && (d.reason || d.reviewOn) && <small>{d.reason}{d.reviewOn ? `${d.reason ? ' · ' : ''}Review on ${fmtDate(d.reviewOn)}` : ''}</small>}
        </div>
        <div><label>Verified By</label><strong className="sm">{d?.decidedBy.name ?? '—'}</strong><small>Technical</small></div>
        <div><label>Verified On</label><strong className="sm">{d ? fmtDate(d.createdAt) : '—'}</strong>{d && <small>{time(d.createdAt)}</small>}</div>
      </div>

      {editing && <Dialog title="Change feasibility decision" wide onClose={() => setEditing(false)}><ReviewForm tender={t} path="review-edit" onDone={() => { setEditing(false); reload(); }} /></Dialog>}
      {earlier.length > 0 && (
        <p className="hint fs-earlier">Earlier: {earlier.map((x) => `${look[x.decision][0]} by ${x.decidedBy.name} on ${fmtDateTime(x.createdAt)}${x.reason ? ` (${x.reason})` : ''}`).join(' · ')}</p>
      )}
    </>
  );
}

// ───────────── Documents: every file, all stages ─────────────

const STAGES: { id: string; label: string }[] = [
  { id: 'BID', label: 'Bid' }, { id: 'TEC', label: 'TEC' }, { id: 'ORDER', label: 'Supply Order' }, { id: 'DELIVERY', label: 'Delivery' }, { id: 'ATP', label: 'ATP' },
];

function DocsTab({ t, reload }: { t: Tender; reload: () => void }) {
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [dupOnly, setDupOnly] = useState(false);
  const dups = t.documents.filter((d) => d.duplicateOf).length;
  const term = q.trim().toLowerCase();
  const match = (d: TenderDocument) => (!stage || (d.stage ?? 'BID') === stage) && (!dupOnly || !!d.duplicateOf)
    && (!term || [d.title ?? '', d.fileName, d.duplicateOf ?? ''].join(' ').toLowerCase().includes(term));
  const groups = STAGES.map((g) => ({ ...g, docs: t.documents.filter((d) => (d.stage ?? 'BID') === g.id && match(d)) })).filter((g) => g.docs.length);
  const shown = groups.reduce((n, g) => n + g.docs.length, 0);
  const present = STAGES.filter((g) => t.documents.some((d) => (d.stage ?? 'BID') === g.id));
  return (
    <>
      <div className="bp-sh">
        <h2>Tender Documents</h2>
        <span className="muted" style={{ fontSize: 12 }}>{t.documents.length} file{t.documents.length === 1 ? '' : 's'}{dups ? ` · ${dups} duplicate${dups === 1 ? '' : 's'} flagged` : ''}</span>
      </div>
      <div className="bp-docbar">
        <input type="search" aria-label="Search documents" placeholder="Search document or file name" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Category" value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">All Categories</option>{present.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
        {dups > 0 && <button type="button" className={`btn sm${dupOnly ? ' pri' : ''}`} aria-pressed={dupOnly} onClick={() => setDupOnly(!dupOnly)}>{dupOnly ? '✓ ' : ''}Duplicates only</button>}
        {(q || stage || dupOnly) && <button type="button" className="linkish" onClick={() => { setQ(''); setStage(''); setDupOnly(false); }}>Reset</button>}
        <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>{shown} shown</span>
      </div>
      <div className="bp-tw">
        <table className="bp-table bp-doctable">
          <colgroup><col /><col className="c-by" /><col className="c-on" /><col className="c-act" /></colgroup>
          <thead><tr><th>Document</th><th>Uploaded By</th><th>Uploaded On</th><th className="r">Actions</th></tr></thead>
          <tbody>
            {groups.length ? groups.flatMap((g) => [
              <tr key={g.id} className="bp-docgroup"><td colSpan={4}>{g.label} · {g.docs.length}</td></tr>,
              ...g.docs.map((d) => (
                <tr key={d.id}>
                  <td>
                    <div className="bp-task">
                      <span className="so-file">{(d.fileName.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</span>
                      <div><b>{d.title ?? d.fileName}</b><small>{d.fileName}{d.size ? ` · ${Math.max(1, Math.round(d.size / 1024))} KB` : ''}</small>
                        {d.duplicateOf && <span className="bp-dup">● Same file as {d.duplicateOf}</span>}</div>
                    </div>
                  </td>
                  <td>{d.uploadedBy?.name ?? '—'}</td>
                  <td className="muted">{fmtDateTime(d.uploadedAt)}</td>
                  <td className="r"><DocActions tender={t} doc={d} /></td>
                </tr>
              )),
            ]) : <tr><td colSpan={4} className="so-empty">{t.documents.length ? 'No documents match the filters.' : 'No documents you can see yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ───────────── Admin: correction log ─────────────

/** Admin only: every correction to a finished step, as a compact amber log, so it isn't mixed up with Activity. */
function Corrections({ t }: { t: Tender }) {
  const logs = t.stepLogs!;
  const [all, setAll] = useState(false);
  const shown = all ? logs : logs.slice(0, 5);
  return (
    <div className="card bp-corr">
      <h2>Corrections <span className="bp-corr-tag">Admin Only</span><span className="muted" style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 400 }}>{logs.length} change{logs.length === 1 ? '' : 's'}</span></h2>
      <ul className="act corr">
        {shown.map((l) => (
          <li key={l.id}>
            <b>{fieldLabel(l.field ?? '')}</b> <span className="muted">({STEP_TITLES[l.step] ?? 'Step'})</span>{' '}
            <s className="muted">{showValue(l.field ?? '', l.oldValue)}</s> → <b>{showValue(l.field ?? '', l.newValue)}</b>
            <span className="corr-meta">{l.byUser.name} · {fmtShort(l.at)}{l.reason ? <> · “{l.reason}”</> : null}</span>
          </li>
        ))}
      </ul>
      {logs.length > 5 && <button type="button" className="linkish" style={{ marginTop: 8 }} onClick={() => setAll(!all)}>{all ? 'Show Fewer' : `Show all ${logs.length}`}</button>}
    </div>
  );
}

