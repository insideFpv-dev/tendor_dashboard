'use client';

import Link from 'next/link';
import { Kpi, useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtShort, waited } from '@/lib/types';

interface Task {
  tenderId: string; orderId: string | null; bidNo: string; title: string; step: number; text: string;
  due: string | null; dueLabel: string; opensOn: string | null; href: string; daysLeft: number | null; locked: boolean;
}
interface Work {
  summary: { dueIn3Days: number; dueThisWeek: number; waitingOnOthers: number; closingIn7Days: number };
  tasks: Task[];
  waiting: { tenderId: string; bidNo: string; title: string; step: number; stepTitle: string; since: string; orderId: string | null }[];
  upcoming: { tenderId: string; orderId: string | null; bidNo: string; title: string; kind: string; at: string; place: string | null }[];
}

const dueText = (t: Task) => {
  if (t.daysLeft == null) return 'Now';
  if (t.daysLeft < 0) return `${-t.daysLeft} day${t.daysLeft === -1 ? '' : 's'} overdue`;
  if (t.daysLeft === 0) return 'Today';
  if (t.daysLeft === 1) return 'Tomorrow';
  return `In ${t.daysLeft} days`;
};
const tone = (d: number | null) => (d == null ? '' : d < 0 || d <= 3 ? 'red' : d <= 7 ? 'amber' : '');

/** Home: what waits on the signed-in user, by deadline (rebuild brief, Part C 1). */
export default function MyWork() {
  const { user } = useAuth();
  const { data, error } = useLoad<Work>(user ? '/me/work' : null);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';

  return (
    <>
      <div className="ph">
        <div>
          <h1>{user ? `${greeting}, ${user.name.split(' ')[0]}` : 'My work'}</h1>
          <p>Everything waiting on you, soonest first.</p>
        </div>
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <div className="g g4">
        <Kpi label="Due in 3 days" value={data ? data.summary.dueIn3Days : '…'} tone={data?.summary.dueIn3Days ? 'bad' : undefined} note="Including overdue" />
        <Kpi label="Due this week" value={data?.summary.dueThisWeek ?? '…'} />
        <Kpi label="Waiting on others" value={data?.summary.waitingOnOthers ?? '…'} note="Your bids, someone else’s step" />
        <Kpi label="Bids closing in 7 days" value={data?.summary.closingIn7Days ?? '…'} />
      </div>

      <div className="g g21">
        <div className="card">
          <h2>My Tasks <small>{data ? `${data.tasks.length}` : ''}</small></h2>
          {data && !data.tasks.length ? <div className="empty"><h3>Nothing waiting on you</h3><div>New tasks appear here as bids move to your steps.</div></div> : (
            <ul className="list tasks">
              {(data?.tasks ?? []).map((t, i) => (
                <li key={`${t.tenderId}-${t.step}-${i}`}>
                  <span className={`due ${tone(t.daysLeft)}`}>
                    <b>{dueText(t)}</b>
                    <small>{t.due ? `${t.dueLabel} ${fmtShort(t.due)}` : ''}</small>
                  </span>
                  <div className="grow">
                    <b>{t.text}</b>
                    <span><span className="mono">{t.bidNo}</span> · {t.title} · step {t.step}</span>
                    {t.locked && t.opensOn && <span className="amber-text">Opens {fmtShort(t.opensOn, t.step !== 8)}</span>}
                  </div>
                  <Link className={`btn sm ${t.locked ? '' : 'pri'}`} href={t.href}>{t.locked ? 'View' : 'Open'}</Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="g" style={{ alignContent: 'start' }}>
          <div className="card">
            <h2>Coming Up <small>Next 14 days</small></h2>
            <ul className="list">
              {data && !data.upcoming.length && <li className="muted">No dates in the next 14 days</li>}
              {(data?.upcoming ?? []).map((u, i) => (
                <li key={i}>
                  <span className="datechip"><b>{fmtShort(u.at, false).split(' ')[0]}</b><small>{fmtShort(u.at, false).split(' ')[1]}</small></span>
                  <div className="grow">
                    <Link href={u.orderId && ['ATP', 'Deliver by', 'Dispatch by'].includes(u.kind) ? `/orders/${u.orderId}` : `/tenders/${u.tenderId}`}><b>{u.kind}</b></Link>
                    <span>{u.title}{u.place ? ` · ${u.place}` : ''} · {fmtShort(u.at)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="card">
            <h2>Waiting on Others</h2>
            <ul className="list">
              {data && !data.waiting.length && <li className="muted">None of your bids are waiting on someone else</li>}
              {(data?.waiting ?? []).map((w) => (
                <li key={w.tenderId}>
                  <div className="grow">
                    <Link href={w.orderId && w.step >= 12 ? `/orders/${w.orderId}` : `/tenders/${w.tenderId}`}><b className="mono">{w.bidNo}</b></Link>
                    <span>{w.title} · {w.stepTitle} · {waited(w.since).toLowerCase()}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
