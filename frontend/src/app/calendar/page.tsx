'use client';

import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ListHead } from '@/components/ListView';
import { useLoad } from '@/components/ui';
import { fmtShort } from '@/lib/types';

interface Ev { kind: string; at: string; allDay: boolean; title: string; bidNo: string; place: string | null; href: string; google: 'sent' | 'error' | null }
interface Data { events: Ev[]; google: { on: boolean; group: string; pending: number; lastError: string | null } }

const IST = 330 * 60_000;
const DAY = 86_400_000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Midnight IST of a calendar day, as a UTC timestamp. */
const istMidnight = (y: number, m: number, d: number) => Date.UTC(y, m, d) - IST;
/** IST calendar day of an instant: "2026-12-18". */
const istDay = (v: string | number) => new Date(new Date(v).getTime() + IST).toISOString().slice(0, 10);
/** Colour groups, as in the brief v2 calendar (mockup 13). */
const GROUPS: { label: string; cls: string; kinds: string[] }[] = [
  { label: 'Meetings', cls: 'k-meet', kinds: ['Pre-bid', 'TEC'] },
  { label: 'Deadlines', cls: 'k-dead', kinds: ['Bid closes', 'Clarification due'] },
  { label: 'ATP / RA', cls: 'k-atp', kinds: ['ATP', 'Reverse auction', 'Matching offer due'] },
  { label: 'Delivery', cls: 'k-del', kinds: ['Deliver by', 'Dispatch by'] },
  { label: 'ePBG / renewals', cls: 'k-epbg', kinds: ['ePBG expires', 'Warranty ends'] },
  { label: 'Other', cls: 'k-other', kinds: ['Bid opens', 'Representation due'] },
];
const kindClass = (k: string) => (k === 'Representation due' ? 'k-rep' : GROUPS.find((g) => g.kinds.includes(k))?.cls ?? 'k-other');

/** Pre-bids, TECs, bid closing and opening, ATPs, deliver-by and dispatch-by dates, all in IST. */
export default function CalendarPage() {
  const now = new Date(Date.now() + IST);
  const [view, setView] = useState<'month' | 'week'>('month');
  const [cursor, setCursor] = useState({ y: now.getUTCFullYear(), m: now.getUTCMonth(), d: now.getUTCDate() });

  // Visible days: the month's weeks (Monday first), or one week
  const days = useMemo(() => {
    if (view === 'week') {
      const base = new Date(Date.UTC(cursor.y, cursor.m, cursor.d));
      const monday = Date.UTC(cursor.y, cursor.m, cursor.d - ((base.getUTCDay() + 6) % 7));
      return Array.from({ length: 7 }, (_, i) => new Date(monday + i * DAY));
    }
    const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
    const start = Date.UTC(cursor.y, cursor.m, 1 - ((first.getUTCDay() + 6) % 7));
    const weeks = Math.ceil((((first.getUTCDay() + 6) % 7) + new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate()) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => new Date(start + i * DAY));
  }, [view, cursor]);
  const from = istMidnight(days[0]!.getUTCFullYear(), days[0]!.getUTCMonth(), days[0]!.getUTCDate());
  const to = from + days.length * DAY;
  const { data, error } = useLoad<Data>(`/calendar?from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`);
  const byDay = useMemo(() => {
    const m = new Map<string, Ev[]>();
    for (const e of data?.events ?? []) m.set(istDay(e.at), [...(m.get(istDay(e.at)) ?? []), e]);
    return m;
  }, [data]);

  function move(dir: number) {
    if (view === 'month') setCursor({ y: cursor.m + dir < 0 ? cursor.y - 1 : cursor.m + dir > 11 ? cursor.y + 1 : cursor.y, m: (cursor.m + dir + 12) % 12, d: 1 });
    else { const d = new Date(Date.UTC(cursor.y, cursor.m, cursor.d + dir * 7)); setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }); }
  }
  const today = istDay(Date.now());
  const title = view === 'month' ? `${MONTHS[cursor.m]} ${cursor.y}` : `${fmtShort(new Date(from).toISOString(), false)} – ${fmtShort(new Date(to - DAY).toISOString(), false)} ${days[6]!.getUTCFullYear()}`;

  return (
    <>
      <ListHead title="Calendar" />
      {error && <div className="alert bad" role="alert">{error}</div>}
      {data && (
        <div className={`alert ${data.google.on ? (data.google.lastError ? 'warn' : 'good') : 'info'}`}>
          {data.google.on
            ? data.google.lastError
              ? <>Google Calendar sync is on, but the last invite failed: {data.google.lastError}</>
              : <><b>Google Calendar sync on.</b> TEC and ATP invites go to {data.google.group}; changes and cancellations update the invite.{data.google.pending ? ` ${data.google.pending} waiting to be sent.` : ''}</>
            : <>Google Calendar sync is off. Admin can switch it on under Settings.</>}
        </div>
      )}

      <div className="card cal-card">
        <div className="cal-bar">
          <button type="button" className="btn sm" aria-label="Previous" onClick={() => move(-1)}><IconChevronLeft size={14} stroke={2} /></button>
          <button type="button" className="btn sm" onClick={() => setCursor({ y: now.getUTCFullYear(), m: now.getUTCMonth(), d: now.getUTCDate() })}>Today</button>
          <button type="button" className="btn sm" aria-label="Next" onClick={() => move(1)}><IconChevronRight size={14} stroke={2} /></button>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <span className="grow" />
          <div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'month'} onClick={() => setView('month')}>Month</button>
            <button type="button" aria-pressed={view === 'week'} onClick={() => setView('week')}>Week</button>
          </div>
        </div>
        <div className={`cal ${view}`}>
          {WD.map((d) => <div key={d} className="hd">{d}</div>)}
          {days.map((d) => {
            const key = d.toISOString().slice(0, 10);
            const evs = byDay.get(key) ?? [];
            return (
              <div key={key} className={`${view === 'month' && d.getUTCMonth() !== cursor.m ? 'off' : ''} ${key === today ? 'today' : ''}`}>
                <span className="n">{d.getUTCDate()}</span>
                {evs.map((e, i) => (
                  <Link key={i} href={e.href} className={`ev ${kindClass(e.kind)}`} title={`${e.kind}: ${e.title}${e.place ? ` · ${e.place}` : ''} · ${e.bidNo}`}>
                    {!e.allDay && view === 'week' && <span className="t">{fmtShort(e.at).split(', ')[1]} </span>}<b>{e.kind}</b> · {e.title}
                    {view === 'week' && e.place && <small> · {e.place}</small>}
                    {e.google === 'sent' && <span className="g" aria-label="In Google Calendar"> ✓</span>}
                  </Link>
                ))}
              </div>
            );
          })}
        </div>
        <div className="cal-legend">
          {GROUPS.map((g) => <span key={g.label} className={`ev ${g.cls}`} title={g.kinds.join(', ')}>● {g.label}</span>)}
          <span className="grow" />
          <span className="muted">✓ in Google Calendar · All times IST</span>
        </div>
      </div>
    </>
  );
}
