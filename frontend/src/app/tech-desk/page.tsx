'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { DocList } from '@/components/Documents';
import { CostForm, ReviewForm, TecTechForm } from '@/components/StepForms';
import { ListHead, ListView, Who } from '@/components/ListView';
import { announceSaved, useEmployees, useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtShort, waited, type Tender, type TenderRow, tenderDefaults } from '@/lib/types';

type Task = 'review' | 'hold' | 'cost' | 'tec';
const TASK: Record<Task, [string, string]> = {
  review: ['Feasibility', 'st st-orange'], hold: ['On hold', 'st st-grey'], cost: ['Cost price', 'st st-blue'], tec: ['Tech TEC attendees', 'st st-purple'],
};
const taskOf = (t: TenderRow): Task | null =>
  t.state !== 'OPEN' ? null
    : t.currentStep === 2 ? (t.onHold ? 'hold' : 'review')
      : t.currentStep === 3 ? 'cost'
        : t.currentStep === 6 && t.tec.tech === 0 ? 'tec' : null;
type Row = { t: TenderRow; task: Task; hours: number };
const H = 3_600_000;

/** Tech's work: feasibility (2), cost price (3), Tech TEC attendees (6). List view; the selected bid opens in the page. */
export default function TechDesk() {
  const { can } = useAuth();
  const { data, error, reload } = useLoad<TenderRow[]>('/tenders?state=OPEN');
  const [selected, setSelected] = useState<string | null>(null);
  const queue = useMemo<Row[] | null>(() => data && data
    .map((t) => ({ t, task: taskOf(t), hours: (Date.now() - new Date(t.atStepSince).getTime()) / H }))
    .filter((x): x is Row => !!x.task), [data]);
  const sel = queue?.find((x) => x.t.id === selected) ?? null;
  const waitTask = (x: Row) => x.task === 'review' || x.task === 'cost';

  return (
    <>
      <ListHead title="Tech Desk" sub="Feasibility · cost price · Tech TEC attendees" />
      {error && <div className="alert bad" role="alert">{error}</div>}

      <ListView<Row>
        rows={queue}
        rowKey={(x) => x.t.id}
        onRow={(x) => setSelected(selected === x.t.id ? null : x.t.id)}
        selectedKey={selected}
        sections={[
          {
            title: 'Task',
            items: [
              { key: 'all', label: 'All', match: () => true },
              { key: 'review', label: 'Feasibility', match: (x) => x.task === 'review' },
              { key: 'cost', label: 'Cost Price', match: (x) => x.task === 'cost' },
              { key: 'tec', label: 'Tech TEC Attendees', match: (x) => x.task === 'tec' },
              { key: 'hold', label: 'On Hold', match: (x) => x.task === 'hold' },
              { key: 'unassigned', label: 'Not Assigned', match: (x) => x.task !== 'tec' && !x.t.techAssignee },
            ],
          },
          {
            title: 'Waiting',
            items: [
              { key: '48', label: 'Over 48 h · Escalated', match: (x) => waitTask(x) && x.hours > 48 },
              { key: '24', label: 'Over 1 Day', match: (x) => waitTask(x) && x.hours > 24 },
              { key: 'today', label: 'Today', match: (x) => waited(x.t.atStepSince) === 'Today' },
            ],
          },
        ]}
        filters={[
          { key: 'bid', label: 'Bid No', kind: 'text', value: (x) => [x.t.bidNo] },
          { key: 'item', label: 'Item', kind: 'text', value: (x) => [x.t.itemCategory] },
          { key: 'task', label: 'Task', kind: 'select', options: (Object.keys(TASK) as Task[]).map((k) => ({ value: k, label: TASK[k][0] })), match: (x, v) => x.task === v },
        ]}
        sort={{ label: 'Waiting', value: (x) => x.t.atStepSince }}
        columns={[
          { key: 'item', label: 'Item', title: true, render: (x) => <>{x.t.itemCategory ?? '—'}{waitTask(x) && x.hours > 48 && <span className="ltag red" style={{ marginLeft: 6 }}>Escalated</span>}</> },
          { key: 'qty', label: 'Qty', num: true, render: (x) => x.t.quantity ?? '—' },
          { key: 'task', label: 'Task', render: (x) => <span className={TASK[x.task][1]}>{TASK[x.task][0]}</span> },
          { key: 'bid', label: 'Bid No', render: (x) => <span className="mono">{x.t.bidNo}</span> },
          { key: 'closes', label: 'Bid Closes', render: (x) => (x.task === 'tec' ? `TEC ${fmtShort(x.t.tecDateTime)}` : fmtShort(x.t.bidEndDate)) },
          { key: 'left', label: 'Left', num: true, render: (x) => <span style={{ fontWeight: 600, color: x.t.urgency === 'red' ? '#B42318' : x.t.urgency === 'amber' ? '#B45309' : undefined }}>{x.t.daysLeft == null ? '—' : x.t.daysLeft < 0 ? 'Closed' : `${x.t.daysLeft} d`}</span> },
          { key: 'wait', label: 'Waiting', num: true, render: (x) => <span style={waitTask(x) && x.hours > 48 ? { color: '#B42318', fontWeight: 600 } : undefined}>{x.task === 'tec' ? '—' : waited(x.t.atStepSince)}</span> },
          { key: 'who', label: 'Assigned', render: (x) => (can('tech_assign.view') && (x.task === 'review' || x.task === 'cost' || x.task === 'hold')
            ? <AssignSelect t={x.t} onDone={reload} />
            : <Who name={x.t.techAssignee?.name ?? (x.task === 'tec' ? 'Tech' : null)} />) },
        ]}
        empty={<><h3>All clear</h3><div>Nothing is waiting for Tech.</div></>}
        onClosePanel={() => setSelected(null)}
        backLabel="Tech Desk"
        panel={sel && <Work key={sel.t.id} id={sel.t.id} task={sel.task} canReview={can('tech_review.edit')} canCost={can('costing.edit')} canTec={can('tec_tech.edit')} onDone={reload} />}
      />
    </>
  );
}

function Work({ id, task, canReview, canCost, canTec, onDone }: { id: string; task: Task; canReview: boolean; canCost: boolean; canTec: boolean; onDone: () => void }) {
  const { data: raw, reload } = useLoad<Tender>(`/tenders/${id}`);
  const t = tenderDefaults(raw);
  const router = useRouter();
  // After a decision, cost price or attendees are saved, open the tender to show the result
  // (instead of leaving Tech on a queue that may now be empty). If it didn't go through, stay here.
  const done = async () => {
    const before = t;
    const after = await api<Tender>(`/tenders/${id}`).catch(() => null);
    const tech = (x: Tender | null) => x?.tecAttendees.filter((a) => a.side === 'TECH').length ?? 0;
    const moved = !!after && !!before && (after.currentStep !== before.currentStep || after.state !== before.state || after.onHold !== before.onHold
      || (task === 'tec' && tech(after) + (after.tecOtherTech?.length ?? 0) > tech(before) + (before.tecOtherTech?.length ?? 0)));
    if (moved) {
      router.push(`/tenders/${id}?tab=${task === 'tec' ? 'tec' : 'tech'}`);
      return;
    }
    reload();
    onDone();
  };
  if (!t) return <div className="card"><span className="spin" /> Loading…</div>;
  const spec = t.documents.filter((d) => d.type === 'TECH_SPEC');
  const title = task === 'cost' ? 'Cost Price' : task === 'tec' ? 'Tech TEC Attendees' : 'Feasibility';
  return (
    <div className="card" key={t.id}>
      <h2>{title}<Link className="btn sm" href={`/tenders/${t.id}`}>Open tender</Link></h2>
      <dl className="facts" style={{ marginBottom: 12 }}>
        <div><dt>Bid no.</dt><dd className="mono">{t.bidNo}</dd></div>
        <div><dt>Item · quantity</dt><dd>{t.itemCategory} × {t.quantity ?? '—'}</dd></div>
        <div><dt>Bid closes</dt><dd>{fmtDateTime(t.bidEndDate)}</dd></div>
      </dl>
      <div style={{ marginBottom: 14 }}><DocList tender={t} docs={spec} empty="No tech spec uploaded" /></div>
      {(task === 'review' || task === 'hold') && (canReview ? <ReviewForm key={t.id} tender={t} onDone={done} /> : <p className="muted">You can view this review but not decide it.</p>)}
      {task === 'cost' && (canCost ? <CostForm key={t.id} tender={t} onDone={done} /> : <p className="muted">You can view this step but not enter the cost price.</p>)}
      {task === 'tec' && (canTec ? <TecTechForm key={t.id} tender={t} onDone={done} /> : <p className="muted">You can view this step but not pick attendees.</p>)}
    </div>
  );
}

/** Tech Manager: give the item to an engineer, right from the list. */
function AssignSelect({ t, onDone }: { t: TenderRow; onDone: () => void }) {
  const people = useEmployees().filter((p) => p.isActive !== false && /tech/i.test(p.role.name));
  return (
    <select aria-label={`Assign ${t.bidNo}`} value={t.techAssignee?.id ?? ''} onClick={(e) => e.stopPropagation()}
      onChange={async (e) => {
        try {
          await api(`/tenders/${t.id}/tech-assignee`, { method: 'PUT', body: { userId: e.target.value || null } });
          announceSaved('Assigned');
          onDone();
        } catch (err) {
          window.alert((err as Error).message);
        }
      }}>
      <option value="">Not assigned</option>
      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

