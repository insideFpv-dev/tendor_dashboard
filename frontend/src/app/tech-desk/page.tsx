'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { DocList } from '@/components/Documents';
import { CostForm, ReviewForm, TecTechForm } from '@/components/StepForms';
import { Kpi, useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtShort, waited, type Tender, type TenderRow, tenderDefaults } from '@/lib/types';

type Task = 'review' | 'hold' | 'cost' | 'tec';
const TASK: Record<Task, [string, string]> = {
  review: ['Can we do it?', 'tag warn'], hold: ['On hold', 'tag'], cost: ['Cost price', 'tag bad'], tec: ['Pick Tech TEC attendees', 'tag'],
};
const taskOf = (t: TenderRow): Task | null =>
  t.state !== 'OPEN' ? null
    : t.currentStep === 2 ? (t.onHold ? 'hold' : 'review')
      : t.currentStep === 3 ? 'cost'
        : t.currentStep === 6 && t.tec.tech === 0 ? 'tec' : null;

/** Tech's work: can we do it? (2), cost price (3), Tech TEC attendees (6). */
export default function TechDesk() {
  const { can } = useAuth();
  const { data, error, reload } = useLoad<TenderRow[]>('/tenders?state=OPEN');
  const [selected, setSelected] = useState<string | null>(null);
  const queue = useMemo(() => (data ?? [])
    .map((t) => ({ t, task: taskOf(t) }))
    .filter((x): x is { t: TenderRow; task: Task } => !!x.task)
    .sort((a, b) => a.t.atStepSince.localeCompare(b.t.atStepSince)), [data]);
  const reviews = queue.filter((x) => x.task === 'review' || x.task === 'hold');
  const costs = queue.filter((x) => x.task === 'cost');
  const soonestCost = [...costs].sort((a, b) => (a.t.bidEndDate ?? '9').localeCompare(b.t.bidEndDate ?? '9'))[0];
  const sel = queue.find((x) => x.t.id === selected) ?? queue[0] ?? null;

  return (
    <>
      <div className="ph">
        <div>
          <h1>Tech Desk</h1>
          <p>Can we do it? · cost price · Tech TEC attendees</p>
        </div>
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <div className="g g4">
        <Kpi label="Reviews waiting" value={data ? reviews.length : '…'} tone={reviews.length ? 'bad' : undefined}
          note={reviews[0] ? `Oldest ${waited(reviews[0].t.atStepSince).toLowerCase()}` : 'None'} />
        <Kpi label="Cost prices due" value={costs.length} tone={costs.length ? 'bad' : undefined}
          note={soonestCost ? `Next closes ${fmtShort(soonestCost.t.bidEndDate, false)}` : 'None'} />
        <Kpi label="TEC attendees to pick" value={queue.filter((x) => x.task === 'tec').length} />
        <Kpi label="On hold" value={queue.filter((x) => x.task === 'hold').length} />
      </div>

      <div className="g g-desk">
        <div className="card">
          <h2>Queue <small>Oldest first</small></h2>
          {data && !queue.length ? <div className="empty"><h3>All clear</h3><div>Nothing is waiting for Tech.</div></div> : (
            <div className="tw">
              <table>
                <thead><tr><th>Bid</th><th>Item · closes</th><th>Task</th><th>Waiting</th></tr></thead>
                <tbody>
                  {queue.map(({ t, task }) => {
                    const w = waited(t.atStepSince);
                    return (
                      <tr key={t.id} className={sel?.t.id === t.id ? 'sel' : ''} onClick={() => setSelected(t.id)} style={{ cursor: 'pointer' }}>
                        <td className="mono">{t.bidNo}</td>
                        <td><b className="ink">{t.itemCategory} × {t.quantity ?? '—'}</b>
                          <span className="sub-line">{task === 'tec' ? `TEC ${fmtShort(t.tecDateTime, false)}` : `Closes ${fmtShort(t.bidEndDate)}`}</span></td>
                        <td><span className={TASK[task][1]}>{TASK[task][0]}</span></td>
                        <td className={w !== 'Today' && task === 'review' ? 'down' : ''}>{w}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {sel && <Work id={sel.t.id} task={sel.task} canReview={can('tech_review.edit')} canCost={can('costing.edit')} canTec={can('tec_tech.edit')} onDone={reload} />}
      </div>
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
      router.push(`/tenders/${id}?tab=${task === 'tec' ? 'tec' : 'bid'}`);
      return;
    }
    reload();
    onDone();
  };
  if (!t) return <div className="card"><span className="spin" /> Loading…</div>;
  const spec = t.documents.filter((d) => d.type === 'TECH_SPEC');
  const title = task === 'cost' ? 'Cost price' : task === 'tec' ? 'Tech TEC attendees' : 'Can we do it?';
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
