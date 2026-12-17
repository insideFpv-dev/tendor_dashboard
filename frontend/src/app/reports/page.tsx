'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { ListHead } from '@/components/ListView';
import { Arr, useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';

/**
 * Reports, after the v3 prototype: tabs, one filter bar, KPI strip and panels. Everything is computed in
 * the browser from one row per bid (GET /reports/records), so every tile, bar and table row drills down
 * to the matching bids under "Tender Records", and every record links to its bid, supply order and customer.
 */

interface Rec {
  id: string; bidNo: string; uploaded: string; close: string | null;
  customerId: string | null; customer: string; org: string; category: string; quantity: number | null;
  ownerId: string | null; owner: string; team: string;
  decision: string | null; pass: boolean; submitted: string | null; qualified: boolean;
  outcome: 'Open' | 'Won' | 'Lost' | 'Passed' | 'Cancelled'; resolved: string | null; ra: 'Yes' | 'No' | null; stage: string; reason: string;
  quoted: number | null; won: number | null; marginPct: number | null;
  orderId: string | null; orderNo: string | null; so: string | null; orderValue: number | null;
  deliveryDue: string | null; delivered: string | null; atp: string | null; invoice: string | null; payDue: string | null;
  paid: string | null; received: number | null; epbg: string | null;
}
interface Data { asOf: string; can: { quoted: boolean; cost: boolean; order: boolean; payment: boolean }; records: Rec[] }

const TABS = ['Overview', 'Bid & Evaluation', 'Sales Performance', 'Order & Delivery', 'Finance & Collections', 'Tender Records'] as const;
type Tab = (typeof TABS)[number];
const OUTCOMES = ['Open', 'Won', 'Lost', 'Passed', 'Cancelled'];
const PRE_STAGES = ['Feasibility', 'Cost price', 'Apply on GeM', 'Pre-bid', 'TEC team', 'Competitors taking part', 'Clarifications and Qualifications', 'Reverse auction and final prices', 'Result'];
const ORDER_STAGES = ['Supply Order', 'Delivery', 'ATP', 'CRAC & Invoice', 'Payment', 'Warranty'];
const BASIS: Record<string, string> = { uploaded: 'Bid uploaded', submitted: 'Bid submitted', resolved: 'Bid decided', so: 'Supply order issued', delivered: 'Delivery completed', invoice: 'Invoice recorded', paid: 'Fully paid' };
const EXC: Record<string, string> = { bid: 'Bid closes in ≤ 7 days', delivery: 'Delivery overdue', payment: 'Payment overdue', epbg: 'ePBG expiry ≤ 60 days' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYMS = 86_400_000;

const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const dt = (s: string) => new Date(`${s}T00:00:00Z`).getTime();
const diff = (a: string, b: string) => Math.round((dt(a) - dt(b)) / DAYMS);
const addDays = (s: string, n: number) => new Date(dt(s) + n * DAYMS).toISOString().slice(0, 10);
const fmt = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : '—');
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const compact = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1).replace(/\.0$/, '')} L` : inr(n));
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—');
const sum = <T,>(a: T[], f: (r: T) => number | null | undefined) => a.reduce((s, r) => s + (f(r) ?? 0), 0);
const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const median = (a: number[]) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); const i = Math.floor(b.length / 2); return b.length % 2 ? b[i]! : (b[i - 1]! + b[i]!) / 2; };
const days = (n: number | null) => (n == null ? '—' : `${Math.round(n)}d`);
const value = (r: Rec) => r.won ?? r.orderValue ?? r.quoted ?? 0;
const owed = (r: Rec) => Math.max(0, (r.orderValue ?? r.won ?? 0) - (r.received ?? 0));

function exception(r: Rec, k: string, today: string) {
  if (k === 'delivery') return !!r.so && !r.delivered && !!r.deliveryDue && r.deliveryDue < today;
  if (k === 'payment') return !!r.invoice && !r.paid && !!r.payDue && r.payDue < today;
  if (k === 'bid') return r.outcome === 'Open' && !r.submitted && !!r.close && diff(r.close, today) >= 0 && diff(r.close, today) <= 7;
  if (k === 'epbg') return !!r.epbg && diff(r.epbg, today) >= 0 && diff(r.epbg, today) <= 60;
  return true;
}

/** Drill keys: "all", "pass", "submitted", "qualified", "won", an exception key, or "field:value". */
function rowset(a: Rec[], key: string | null, today: string) {
  if (!key || key === 'all') return a;
  if (key === 'pass') return a.filter((r) => r.pass);
  if (key === 'submitted') return a.filter((r) => r.submitted);
  if (key === 'qualified') return a.filter((r) => r.qualified);
  if (key === 'won') return a.filter((r) => r.outcome === 'Won');
  if (key === 'decided') return a.filter((r) => r.outcome === 'Won' || r.outcome === 'Lost');
  if (key === 'pipeline') return a.filter((r) => r.outcome === 'Open' && r.submitted);
  if (key === 'orders') return a.filter((r) => r.so);
  if (key === 'backlog') return a.filter((r) => r.so && !r.delivered);
  if (key === 'delivered') return a.filter((r) => r.delivered);
  if (key === 'ontime') return a.filter((r) => r.delivered && r.deliveryDue && r.delivered <= r.deliveryDue);
  if (key === 'late-done') return a.filter((r) => r.delivered && r.deliveryDue && r.delivered > r.deliveryDue);
  if (key === 'atp-pending') return a.filter((r) => r.delivered && !r.atp);
  if (key === 'invoiced') return a.filter((r) => r.invoice);
  if (key === 'paid') return a.filter((r) => r.paid);
  if (key === 'outstanding') return a.filter((r) => r.invoice && !r.paid);
  if (key === 'closed') return a.filter((r) => r.outcome === 'Passed' || r.outcome === 'Cancelled');
  if (key in EXC) return a.filter((r) => exception(r, key, today));
  if (key.startsWith('age:')) { const [lo, hi] = key.slice(4).split('-').map(Number); return a.filter((r) => r.invoice && !r.paid && r.payDue && ageBand(r.payDue, today, lo!, hi!)); }
  const [field, ...v] = key.split(':');
  const want = v.join(':');
  if (field === 'openstage') return a.filter((r) => r.outcome === 'Open' && r.stage === want);
  if (/^\d{4}-\d{2}$/.test(want)) return a.filter((r) => String((r as unknown as Record<string, unknown>)[field!] ?? '').startsWith(want) && (field !== 'resolved' || r.outcome === 'Won'));
  return a.filter((r) => String((r as unknown as Record<string, unknown>)[field!] ?? '') === want);
}
const ageBand = (due: string, today: string, lo: number, hi: number) => { const d = diff(today, due); return lo < 0 ? d <= 0 : d >= lo && d <= hi; };
const DRILL_LABEL = (k: string) => ({
  all: 'All records', pass: 'Feasible', submitted: 'Applied on GeM', qualified: 'Qualified at TEC', won: 'Won', decided: 'Won or lost', pipeline: 'Submitted, open',
  orders: 'With a supply order', backlog: 'Not yet delivered', delivered: 'Delivered', ontime: 'Delivered on time', 'late-done': 'Delivered late', 'atp-pending': 'ATP pending',
  invoiced: 'Invoiced', paid: 'Paid', outstanding: 'Invoice unpaid', closed: 'Passed or cancelled', ...EXC,
} as Record<string, string>)[k] ?? (/^(submitted|resolved):\d{4}-\d{2}$/.test(k) ? `${k.startsWith('s') ? 'Submitted' : 'Won'} in ${MON[Number(k.slice(-2)) - 1]} ${k.slice(-7, -3)}` : null) ?? (k.startsWith('age:') ? `Overdue ${k.slice(4).replace('-1-0', 'not due').replace('-', '–')} days` : k.replace(/^openstage:/, 'Open at ').replace(/^(\w+):/, (_, f: string) => `${({ owner: 'PM', team: 'Team', customer: 'Customer', org: 'Organisation', stage: 'Stage', reason: 'Reason', outcome: 'Outcome' } as Record<string, string>)[f] ?? f}: `));

export default function ReportsPage() {
  return <Suspense fallback={<div className="muted"><span className="spin" /> Loading reports…</div>}><Reports /></Suspense>;
}

function Reports() {
  const { can } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const { data, error } = useLoad<Data>('/reports/records');
  const today = istToday();
  const [tab, setTab] = useState<Tab>((TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'Overview');
  const [drill, setDrill] = useState<string | null>(params.get('drill'));
  const [f, setF] = useState({ period: '12', from: `${today.slice(0, 4)}-01-01`, to: today, owner: '', basis: 'uploaded', team: '', stage: '', outcome: '', value: '', ra: '', exc: '', q: '' });
  const [more, setMore] = useState(false);
  const [mode, setMode] = useState<'Count' | 'Value'>('Count');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Rec | null>(null);
  const [defs, setDefs] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setDrill(null); setPage(0); };

  // Keep tab and drill-down in the address, so a view can be shared or opened from elsewhere
  useEffect(() => {
    const qs = new URLSearchParams();
    if (tab !== 'Overview') qs.set('tab', tab);
    if (drill) qs.set('drill', drill);
    const next = `${path}${qs.size ? `?${qs}` : ''}`;
    if (next !== `${path}${params.size ? `?${params}` : ''}`) router.replace(next, { scroll: false });
  }, [tab, drill]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = data?.records ?? [];
  const owners = useMemo(() => [...new Set(all.map((r) => r.owner))].sort(), [all]);
  const teams = useMemo(() => [...new Set(all.map((r) => r.team))].filter((x) => x !== '—').sort(), [all]);
  const stages = useMemo(() => [...new Set(all.map((r) => r.stage))].sort((x, y) => order(x) - order(y)), [all]);

  const a = useMemo(() => {
    const from = f.period === 'all' ? '1900-01-01' : f.period === 'custom' ? f.from : f.period === 'fy' ? fyStart(today) : addDays(today, -Math.round(Number(f.period) * 30.4375) + 1);
    const to = f.period === 'custom' ? f.to : today;
    const q = f.q.trim().toLowerCase();
    return all.filter((r) => {
      const d = r[f.basis as keyof Rec] as string | null;
      if (!d || d < from || d > to) return false;
      if (f.owner && r.owner !== f.owner) return false;
      if (f.team && r.team !== f.team) return false;
      if (f.stage && r.stage !== f.stage) return false;
      if (f.outcome && r.outcome !== f.outcome) return false;
      if (f.ra && r.ra !== f.ra) return false;
      if (f.value) { const v = r.quoted ?? r.won; if (f.value === 'missing' ? v != null : v == null || (f.value === 'small' ? v >= 1e6 : f.value === 'mid' ? v < 1e6 || v >= 1e7 : v < 1e7)) return false; }
      if (f.exc && !exception(r, f.exc, today)) return false;
      if (q && ![r.bidNo, r.customer, r.category, r.org, r.orderNo ?? ''].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [all, f, today]);

  if (error) return <><ListHead title="Reports" /><div className="alert bad" role="alert">{error}</div></>;
  if (!data) return <><ListHead title="Reports" /><div className="muted"><span className="spin" /> Loading reports…</div></>;
  const cv = data.can;
  const s = stats(a, today);
  const go = (key: string) => { setDrill(key); setTab('Tender Records'); setPage(0); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const money = (n: number, ok = cv.order || cv.quoted) => (ok ? compact(n) : '—');
  const chips = (['owner', 'team', 'stage', 'outcome', 'value', 'ra', 'exc', 'q'] as const).filter((k) => f[k]);
  const list = rowset(a, drill, today);

  const common: M[] = [
    ['Submitted bids', s.submitted.length, `${a.length} bids uploaded`, 'submitted'],
    ['Decided win rate', pct(s.won.length, s.won.length + s.lost.length), `${s.won.length} won · ${s.lost.length} lost`, 'decided'],
    ['Won bid value', money(s.revenue), `${s.won.length} won bids`, 'won', 'green'],
    ['Active bid pipeline', money(sum(s.pipeline, (r) => r.quoted), cv.quoted), `${s.pipeline.length} submitted, open`, 'pipeline'],
    ['Open order book', money(sum(s.backlog, (r) => r.orderValue)), `${s.backlog.length} undelivered orders`, 'backlog'],
    ['Receivables', money(s.outstanding, cv.payment), `${s.overdue.length} overdue invoices`, 'outstanding'],
  ];
  const trendPanel = (
    <Panel title="Submitted vs Won" sub="Monthly activity · click a month"
      extra={<select aria-label="Chart shows" value={mode} onChange={(e) => setMode(e.target.value as 'Count' | 'Value')}><option>Count</option>{(cv.quoted || cv.order) && <option>Value</option>}</select>}>
      <Trend a={a} mode={mode} today={today} onPick={(m, which) => go(`${which}:${m}`)} />
    </Panel>
  );
  const exceptions = <Bars go={go} rows={Object.entries(EXC).map(([k, n]) => ({ n, v: a.filter((r) => exception(r, k, today)).length, key: k, color: k === 'delivery' || k === 'payment' ? '#C63B47' : '#BA914B' }))} />;
  const pipeline = <Bars go={go} rows={PRE_STAGES.map((n) => { const g = a.filter((r) => r.outcome === 'Open' && r.stage === n); const v = sum(g, (r) => r.quoted); return { n, v: cv.quoted ? v : g.length, label: cv.quoted ? `${g.length} · ${compact(v)}` : String(g.length), key: `openstage:${n}` }; }).filter((r) => r.label !== '0' && r.label !== '0 · ₹0')} />;
  const ageing = <Bars go={go} rows={([['Not due', -1, 0], ['1–30 days', 1, 30], ['31–60 days', 31, 60], ['61–90 days', 61, 90], ['90+ days', 91, 99999]] as [string, number, number][]).map(([n, lo, hi], i) => {
    const v = sum(a.filter((r) => r.invoice && !r.paid && r.payDue && ageBand(r.payDue, today, lo, hi)), owed);
    return { n, v, label: money(v, cv.payment), key: `age:${lo}-${hi}`, color: i === 0 ? '#31845D' : '#C63B47' };
  })} />;
  const group = (key: 'owner' | 'team' | 'customer' | 'org') => <GroupTable a={a} k={key} go={go} money={money} today={today} />;

  let m: M[] = [];
  let body: React.ReactNode = null;
  if (tab === 'Overview') {
    m = common;
    body = (
      <>
        <div className="rp-grid">{trendPanel}<Panel title="Tender Conversion" sub="Uploaded to won · selected cohort"><Funnel a={a} go={go} /></Panel></div>
        <div className="rp-grid eq"><Panel title="Open Pipeline by Stage" sub={cv.quoted ? 'Quoted value · includes pre-submission bids' : 'Open bids'}>{pipeline}</Panel><Panel title="Needs Attention" sub="Click a row to see the bids">{exceptions}</Panel></div>
        <div className="rp-grid eq"><Panel title="Sales Performance" sub="Won / decided bids">{group('owner')}</Panel><Panel title="Receivables Ageing" sub="Unpaid invoice balance by due date">{ageing}</Panel></div>
      </>
    );
  }
  if (tab === 'Bid & Evaluation') {
    m = [common[0]!, common[1]!, ['TEC qualification', pct(a.filter((r) => r.qualified).length, s.submitted.length), 'Qualified / submitted', 'qualified'], ['Upload-to-win', pct(s.won.length, a.length), 'All uploaded bids', 'won'],
      ['Tech decision time', days(s.decisionDays), 'Median upload to decision', 'pass'], ['Passed / cancelled', a.filter((r) => r.outcome === 'Passed' || r.outcome === 'Cancelled').length, 'Left out of the win rate', 'closed']];
    body = (
      <>
        <div className="rp-grid">{trendPanel}<Panel title="Tender Conversion" sub="Cohort progress"><Funnel a={a} go={go} /></Panel></div>
        <div className="rp-grid eq">
          <Panel title="Loss and Pass Reasons" sub="Recorded primary reason"><Bars go={go} rows={[...new Set(a.map((r) => r.reason).filter(Boolean))].map((n) => ({ n, v: a.filter((r) => r.reason === n).length, key: `reason:${n}` })).sort((x, y) => y.v - x.v)} /></Panel>
          <Panel title="Open Pipeline by Stage" sub="Open bids">{pipeline}</Panel>
        </div>
      </>
    );
  }
  if (tab === 'Sales Performance') {
    m = [common[0]!, common[1]!, common[2]!, common[3]!, ['Average won value', s.won.length ? money(s.revenue / s.won.length) : '—', 'Per won bid', 'won'], ['Active customers', new Set(a.map((r) => r.customer)).size, 'In selected cohort', 'all']];
    body = (
      <>
        <div className="rp-grid eq"><Panel title="Sales PM Performance" sub="Click a person to see their bids">{group('owner')}</Panel><Panel title="Team Performance" sub="By the PM's role">{group('team')}</Panel></div>
        <div className="rp-grid eq"><Panel title="Customer Performance" sub="Customer-level bid outcomes">{group('customer')}</Panel><Panel title="Organisation Performance" sub="Organisation-level bid outcomes">{group('org')}</Panel></div>
      </>
    );
  }
  if (tab === 'Order & Delivery') {
    const done = s.orders.filter((r) => r.delivered);
    const on = done.filter((r) => r.deliveryDue && r.delivered! <= r.deliveryDue);
    m = [['Supply orders', s.orders.length, `${money(sum(s.orders, (r) => r.orderValue))} order value`, 'orders'], common[4]!, ['Delivered orders', done.length, 'Delivery marked done', 'delivered'],
      ['On-time delivery', pct(on.length, done.length), 'Delivered orders only', 'ontime'], ['Overdue deliveries', s.late.length, 'Past approved deadline', 'delivery', 'red'], ['ATP pending', a.filter((r) => r.delivered && !r.atp).length, 'Delivered, acceptance pending', 'atp-pending']];
    body = (
      <>
        <div className="rp-grid eq">
          <Panel title="Order Fulfilment" sub="Orders by current stage"><Bars go={go} rows={ORDER_STAGES.map((n) => ({ n, v: s.orders.filter((r) => r.stage === n).length, key: `stage:${n}` }))} /></Panel>
          <Panel title="Needs Attention" sub="Deadline exceptions">{exceptions}</Panel>
        </div>
        <div className="rp-grid eq">
          <Panel title="Delivery Performance" sub="On time against late, completed deliveries"><Bars go={go} rows={[{ n: 'On time', v: on.length, color: '#31845D', key: 'ontime' }, { n: 'Late', v: done.length - on.length, color: '#C63B47', key: 'late-done' }]} /></Panel>
          <Panel title="Open Order Book by PM" sub="Undelivered order value"><Bars go={go} rows={owners.map((n) => { const v = sum(s.backlog.filter((r) => r.owner === n), (r) => r.orderValue); return { n, v, label: money(v), key: `owner:${n}` }; }).filter((r) => r.v)} /></Panel>
        </div>
      </>
    );
  }
  if (tab === 'Finance & Collections') {
    const paidRows = a.filter((r) => r.paid && r.delivered);
    m = [['Invoiced value', money(sum(s.invoiced, (r) => r.orderValue), cv.payment), `${s.invoiced.length} invoices`, 'invoiced'], ['Payments received', money(s.received, cv.payment), 'Against recorded invoices', 'paid', 'green'], common[5]!,
      ['Overdue balance', money(sum(s.overdue, owed), cv.payment), `${s.overdue.length} invoices`, 'payment', 'red'],
      ['Gross bid margin', cv.cost ? (s.margin == null ? '—' : `${s.margin.toFixed(1)}%`) : '—', cv.cost ? 'Average on won bids' : 'Needs cost access', 'won'],
      ['Delivery to payment', days(avg(paidRows.map((r) => diff(r.paid!, r.delivered!)))), 'Average · paid orders', 'paid']];
    const custs = [...new Set(s.invoiced.map((r) => r.customer))].map((n) => ({ n, v: sum(s.invoiced.filter((r) => r.customer === n && !r.paid), owed), key: `customer:${n}` })).filter((r) => r.v).sort((x, y) => y.v - x.v).slice(0, 8);
    body = (
      <>
        <div className="rp-grid eq"><Panel title="Receivables Ageing" sub="By invoice due date">{ageing}</Panel><Panel title="Outstanding by Customer" sub="Unpaid invoice balance"><Bars go={go} rows={custs.map((r) => ({ ...r, label: money(r.v, cv.payment) }))} /></Panel></div>
        <div className="rp-grid eq">
          <Panel title="Collection Status" sub="Invoice value"><Bars go={go} rows={[{ n: 'Received', v: s.received, label: money(s.received, cv.payment), color: '#31845D', key: 'paid' }, { n: 'Outstanding', v: s.outstanding, label: money(s.outstanding, cv.payment), key: 'outstanding' }]} /></Panel>
          <Panel title="Finance Exceptions" sub="Payment and guarantee deadlines">{exceptions}</Panel>
        </div>
      </>
    );
  }

  return (
    <div className="rp">
      <ListHead title="Reports" sub="Performance, bottlenecks and cash across the tender lifecycle">
        <button type="button" className="btn" onClick={() => setDefs(true)}>Metric definitions</button>
        {can('act_export.view') && <button type="button" className="btn pri" onClick={() => exportCsv(list, drill)}>↓ Export CSV</button>}
      </ListHead>

      <nav className="rp-tabs" role="tablist" aria-label="Report">
        {TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} className={t === tab ? 'on' : ''} onClick={() => { setTab(t); if (t !== 'Tender Records') setDrill(null); setPage(0); }}>{t}</button>)}
      </nav>

      <div className="rp-filters2">
        <div className="rp-fl">
          <Sel label="Period · cohort" value={f.period} onChange={set('period')} opts={[['12', 'Last 12 months'], ['6', 'Last 6 months'], ['3', 'Last 3 months'], ['fy', `FY ${fyLabel(today)} to date`], ['all', 'All dates'], ['custom', 'Custom dates']]} />
          <Sel label="Sales PM" value={f.owner} onChange={set('owner')} opts={[['', 'All PMs'], ...owners.map((o) => [o, o] as [string, string])]} />
          <div className="rp-fb">
            <button type="button" className="btn sm" onClick={() => setMore(!more)}>{more ? 'Fewer filters ▴' : 'More filters ▾'}</button>
            <button type="button" className="linkish" onClick={() => { setF({ ...f, period: '12', owner: '', basis: 'uploaded', team: '', stage: '', outcome: '', value: '', ra: '', exc: '', q: '' }); setDrill(null); setPage(0); }}>Reset</button>
          </div>
        </div>
        {f.period === 'custom' && (
          <div className="rp-fl">
            <div className="rp-f"><label htmlFor="rp-from">From</label><input id="rp-from" type="date" value={f.from} onChange={(e) => set('from')(e.target.value)} /></div>
            <div className="rp-f"><label htmlFor="rp-to">Until</label><input id="rp-to" type="date" value={f.to} onChange={(e) => set('to')(e.target.value)} /></div>
          </div>
        )}
        {more && (
          <div className="rp-fl">
            <Sel label="Date basis" value={f.basis} onChange={set('basis')} opts={Object.entries(BASIS)} />
            <Sel label="Team" value={f.team} onChange={set('team')} opts={[['', 'All teams'], ...teams.map((t) => [t, t] as [string, string])]} />
            <Sel label="Current stage" value={f.stage} onChange={set('stage')} opts={[['', 'All stages'], ...stages.map((t) => [t, t] as [string, string])]} />
            <Sel label="Bid outcome" value={f.outcome} onChange={set('outcome')} opts={[['', 'All outcomes'], ...OUTCOMES.map((t) => [t, t] as [string, string])]} />
            {cv.quoted && <Sel label="Bid value" value={f.value} onChange={set('value')} opts={[['', 'All values'], ['small', 'Below ₹10 L'], ['mid', '₹10 L–₹1 Cr'], ['large', '₹1 Cr and above'], ['missing', 'Value not recorded']]} />}
            <Sel label="Reverse auction" value={f.ra} onChange={set('ra')} opts={[['', 'All'], ['Yes', 'Applicable'], ['No', 'Not applicable']]} />
            <Sel label="Exception" value={f.exc} onChange={set('exc')} opts={[['', 'All'], ...Object.entries(EXC)]} />
            <div className="rp-f wide"><label htmlFor="rp-q">Search</label><input id="rp-q" placeholder="Bid no., order no., customer" value={f.q} onChange={(e) => set('q')(e.target.value)} /></div>
          </div>
        )}
        <div className="rp-meta">
          <span>{a.length} of {all.length} bids</span><span>· Date basis: {BASIS[f.basis]}</span>
          {chips.map((k) => <button key={k} type="button" className="rp-chip" onClick={() => set(k)('')}>{k === 'exc' ? EXC[f.exc] : k === 'value' ? 'Value band' : f[k]} ×</button>)}
        </div>
      </div>

      {tab === 'Tender Records' ? (
        <section className="rp-panel">
          <div className="rp-ph">
            <div><h2>{drill ? DRILL_LABEL(drill) : 'Tender Records'}</h2><p>{list.length} matching bid{list.length === 1 ? '' : 's'}</p></div>
            {drill ? <button type="button" className="linkish" onClick={() => { setDrill(null); setPage(0); }}>Clear drill-down ×</button> : <span className="muted" style={{ fontSize: 12 }}>Click a row for details</span>}
          </div>
          <Records list={list} page={page} setPage={setPage} onOpen={setOpen} money={money} />
        </section>
      ) : (
        <>
          <div className="rp-metrics">
            {m.map(([l, v, sub, key, tone]) => (
              <button key={l} type="button" className="rp-metric" onClick={() => go(key)} title="See these bids">
                <label>{l}</label><strong className={tone ?? ''}>{v}</strong><small>{sub}</small>
              </button>
            ))}
          </div>
          {body}
        </>
      )}
      <p className="hint">Live data as of {new Date(data.asOf).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })} IST. Figures use the selected date basis; amounts you don&apos;t have access to show as —.</p>

      {open && <RecordDrawer r={open} money={money} cv={cv} onClose={() => setOpen(null)} onDrill={(k) => { setOpen(null); go(k); }} />}
      {defs && <Definitions onClose={() => setDefs(false)} />}
    </div>
  );
}

type M = [string, React.ReactNode, string, string, string?];

function stats(a: Rec[], today: string) {
  const won = a.filter((r) => r.outcome === 'Won');
  const orders = a.filter((r) => r.so);
  const invoiced = a.filter((r) => r.invoice);
  const margins = won.map((r) => r.marginPct).filter((x): x is number => x != null);
  return {
    submitted: a.filter((r) => r.submitted), won, lost: a.filter((r) => r.outcome === 'Lost'), pipeline: a.filter((r) => r.outcome === 'Open' && r.submitted),
    orders, backlog: orders.filter((r) => !r.delivered), late: a.filter((r) => exception(r, 'delivery', today)),
    invoiced, received: sum(invoiced, (r) => r.received), outstanding: sum(invoiced.filter((r) => !r.paid), owed), overdue: a.filter((r) => exception(r, 'payment', today)),
    revenue: sum(won, (r) => r.won), margin: avg(margins),
    decisionDays: median(a.filter((r) => r.decision).map((r) => diff(r.decision!, r.uploaded))),
  };
}
const order = (st: string) => { const i = [...PRE_STAGES, ...ORDER_STAGES].indexOf(st); return i < 0 ? 99 : i; };
const fyStart = (today: string) => { const y = Number(today.slice(0, 4)); return `${Number(today.slice(5, 7)) >= 4 ? y : y - 1}-04-01`; };
const fyLabel = (today: string) => { const y = Number(fyStart(today).slice(0, 4)); return `${y}–${String(y + 1).slice(2)}`; };

function Panel({ title, sub, extra, children }: { title: string; sub?: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rp-panel">
      <div className="rp-ph"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{extra}</div>
      {children}
    </section>
  );
}

function Sel({ label, value, onChange, opts }: { label: string; value: string; onChange: (v: string) => void; opts: [string, string][] }) {
  const id = `rp-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <div className="rp-f">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </div>
  );
}

function Bars({ rows, go }: { rows: { n: string; v: number; label?: string; key?: string; color?: string }[]; go: (k: string) => void }) {
  if (!rows.length) return <div className="rp-empty">No matching bids</div>;
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <div className="rp-rows">
      {rows.map((r) => (
        <button key={r.n} type="button" className="rp-brow" disabled={!r.key || !r.v} onClick={() => r.key && go(r.key)}>
          <span className="n">{r.n}</span>
          <span className="rp-track"><i style={{ width: `${(r.v / max) * 100}%`, background: r.color ?? '#37393E' }} /></span>
          <b>{r.label ?? r.v}</b>
        </button>
      ))}
    </div>
  );
}

function Funnel({ a, go }: { a: Rec[]; go: (k: string) => void }) {
  const vals: [string, number, string][] = [['Uploaded', a.length, 'all'], ['Feasible', a.filter((r) => r.pass).length, 'pass'], ['Applied on GeM', a.filter((r) => r.submitted).length, 'submitted'],
    ['Qualified at TEC', a.filter((r) => r.qualified).length, 'qualified'], ['Won', a.filter((r) => r.outcome === 'Won').length, 'won']];
  return (
    <>
      <div className="rp-rows">
        {vals.map(([n, v, k], i) => (
          <button key={n} type="button" className="rp-brow funnel" onClick={() => go(k)}>
            <span className="n">{n}</span>
            <span className="rp-track"><i style={{ width: `${a.length ? (v / a.length) * 100 : 0}%`, background: i === 4 ? '#31845D' : '#36383E' }} /></span>
            <b>{v} · {pct(v, a.length)}</b>
          </button>
        ))}
      </div>
      <div className="rp-foot">Cohort conversion · {pct(vals[4]![1], vals[0]![1])} uploaded-to-win</div>
    </>
  );
}

function Trend({ a, mode, today, onPick }: { a: Rec[]; mode: 'Count' | 'Value'; today: string; onPick: (month: string, which: 'submitted' | 'resolved') => void }) {
  const months: string[] = [];
  const y = Number(today.slice(0, 4)); const mo = Number(today.slice(5, 7));
  for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(y, mo - 1 - i, 1)); months.push(d.toISOString().slice(0, 7)); }
  const v = months.map((m) => [
    sum(a.filter((r) => r.submitted?.startsWith(m)), (r) => (mode === 'Count' ? 1 : r.quoted)),
    sum(a.filter((r) => r.outcome === 'Won' && r.resolved?.startsWith(m)), (r) => (mode === 'Count' ? 1 : r.won)),
  ]);
  const max = Math.max(1, ...v.flat());
  const x0 = 42, y0 = 157, plot = 565, H = 136;
  return (
    <>
      <svg className="rp-chart" viewBox="0 0 620 192" role="img" aria-label="Monthly submitted and won bids">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}><path d={`M${x0} ${y0 - H * t}H610`} stroke="#ECEEF0" /><text x="35" y={y0 - H * t + 4} fontSize="9" textAnchor="end" fill="#898C94">{mode === 'Count' ? Math.round(max * t) : `${Math.round((max * t) / 1e5)}L`}</text></g>
        ))}
        {v.map(([s, w], i) => {
          const x = x0 + (i * plot) / 12 + 6;
          const m = months[i]!;
          return (
            <g key={m}>
              <rect x={x} y={y0 - (H * s!) / max} width="13" height={(H * s!) / max} rx="2" fill="#292B30" className="rp-bar" onClick={() => s && onPick(m, 'submitted')}><title>{`${MON[Number(m.slice(5)) - 1]} submitted: ${mode === 'Count' ? s : inr(s!)}`}</title></rect>
              <rect x={x + 16} y={y0 - (H * w!) / max} width="13" height={(H * w!) / max} rx="2" fill="#31845D" className="rp-bar" onClick={() => w && onPick(m, 'resolved')}><title>{`${MON[Number(m.slice(5)) - 1]} won: ${mode === 'Count' ? w : inr(w!)}`}</title></rect>
              <text x={x + 14} y="175" textAnchor="middle" fontSize="10" fill="#777B83">{MON[Number(m.slice(5)) - 1]}</text>
            </g>
          );
        })}
      </svg>
      <div className="rp-legend"><span><i style={{ background: '#292B30' }} />Submitted</span><span><i style={{ background: '#31845D' }} />Won</span><span>Click a bar to see those bids</span></div>
    </>
  );
}

function GroupTable({ a, k, go, money, today }: { a: Rec[]; k: 'owner' | 'team' | 'customer' | 'org'; go: (key: string) => void; money: (n: number) => string; today: string }) {
  const keys = [...new Set(a.map((r) => r[k]))].map((key) => ({ key, s: stats(a.filter((r) => r[k] === key), today) }))
    .sort((x, y) => y.s.revenue - x.s.revenue || y.s.submitted.length - x.s.submitted.length);
  const head = { owner: 'Sales PM', team: 'Team', customer: 'Customer', org: 'Organisation' }[k];
  return (
    <div className="rp-tw">
      <table className="rp-table">
        <thead><tr><th>{head}</th><th className="num">Submitted</th><th className="num">Won</th><th className="num">Win rate</th><th className="num">Won value</th></tr></thead>
        <tbody>
          {keys.length ? keys.map(({ key, s }) => (
            <tr key={key} className="click" onClick={() => go(`${k}:${key}`)}>
              <td><span className="linkish">{key}</span></td><td className="num">{s.submitted.length}</td><td className="num">{s.won.length}</td>
              <td className="num">{pct(s.won.length, s.won.length + s.lost.length)}</td><td className="num">{money(s.revenue)}</td>
            </tr>
          )) : <tr><td colSpan={5} className="rp-empty">No matching bids</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const OUT_CLS: Record<string, string> = { Won: 'good', Lost: 'bad', Open: 'pending', Passed: 'bad', Cancelled: 'bad' };

function Records({ list, page, setPage, onOpen, money }: { list: Rec[]; page: number; setPage: (n: number) => void; onOpen: (r: Rec) => void; money: (n: number) => string }) {
  const n = 25;
  const p = Math.min(page, Math.max(0, Math.ceil(list.length / n) - 1));
  const part = list.slice(p * n, (p + 1) * n);
  return (
    <>
      <div className="rp-tw tall">
        <table className="rp-table">
          <thead><tr><th>Bid</th><th>Customer</th><th>Sales PM</th><th>Current stage</th><th>Outcome</th><th className="num">Value</th><th>Bid closes</th><th className="r">Action</th></tr></thead>
          <tbody>
            {part.length ? part.map((r) => (
              <tr key={r.id} className="click" onClick={() => onOpen(r)}>
                <td><Link className="mono rp-bid" href={`/tenders/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.bidNo}</Link>{r.orderNo && <small className="rp-sub2">SO <Link href={`/orders/${r.orderId}`} onClick={(e) => e.stopPropagation()}>{r.orderNo}</Link></small>}</td>
                <td>{r.customerId ? <Link href={`/customers?id=${r.customerId}`} onClick={(e) => e.stopPropagation()}>{r.customer}</Link> : r.customer}</td>
                <td>{r.owner}</td><td>{r.stage}</td>
                <td><span className={`bp-st ${OUT_CLS[r.outcome]}`}><i />{r.outcome}</span></td>
                <td className="num">{value(r) ? money(value(r)) : '—'}</td><td>{fmt(r.close)}</td>
                <td className="r"><button type="button" className="linkish" onClick={(e) => { e.stopPropagation(); onOpen(r); }}>View<Arr up /></button></td>
              </tr>
            )) : <tr><td colSpan={8} className="rp-empty">No matching bids</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="rp-tfoot">
        <span>{list.length ? p * n + 1 : 0}–{Math.min((p + 1) * n, list.length)} of {list.length}</span>
        <div className="row"><button type="button" className="btn sm" disabled={p === 0} onClick={() => setPage(p - 1)}>‹ Previous</button><button type="button" className="btn sm" disabled={(p + 1) * n >= list.length} onClick={() => setPage(p + 1)}>Next ›</button></div>
      </div>
    </>
  );
}

function RecordDrawer({ r, money, cv, onClose, onDrill }: { r: Rec; money: (n: number, ok?: boolean) => string; cv: Data['can']; onClose: () => void; onDrill: (k: string) => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const drillBtn = (label: string, key: string) => <button type="button" className="linkish" onClick={() => onDrill(key)}>{label}</button>;
  const facts: [string, React.ReactNode][] = [
    ['Bid', <Link key="b" className="mono" href={`/tenders/${r.id}`}>{r.bidNo}</Link>],
    ['Customer', r.customerId ? <Link key="c" href={`/customers?id=${r.customerId}`}>{r.customer}</Link> : r.customer],
    ['Organisation', drillBtn(r.org, `org:${r.org}`)], ['Item', r.category], ['Quantity', r.quantity ?? '—'],
    ['Sales PM', drillBtn(r.owner, `owner:${r.owner}`)], ['Team', drillBtn(r.team, `team:${r.team}`)],
    ['Current stage', drillBtn(r.stage, `stage:${r.stage}`)], ['Outcome', drillBtn(r.outcome, `outcome:${r.outcome}`)],
    ['Uploaded', fmt(r.uploaded)], ['Bid closes', fmt(r.close)], ['Applied on GeM', fmt(r.submitted)], ['Decided', fmt(r.resolved)],
    ['Quoted value', r.quoted != null ? inr(r.quoted) : cv.quoted ? '—' : 'No access'], ['Won value', r.won != null ? inr(r.won) : '—'],
    ...(cv.cost ? [['Margin', r.marginPct != null ? `${r.marginPct}%` : '—'] as [string, React.ReactNode]] : []),
    ['Supply order', r.orderId ? <Link key="o" className="mono" href={`/orders/${r.orderId}`}>{r.orderNo ?? 'Open'}</Link> : '—'],
    ['Delivery deadline', fmt(r.deliveryDue)], ['Delivered', fmt(r.delivered)], ['ATP completed', fmt(r.atp)],
    ['Invoice', fmt(r.invoice)], ['Payment due', fmt(r.payDue)], ['Paid', fmt(r.paid)],
    ['Received', r.received != null ? money(r.received, cv.payment) : '—'], ['ePBG valid until', fmt(r.epbg)],
    ['Loss / pass reason', r.reason ? <span key="rr" className={r.outcome === 'Passed' ? 'reason-red' : ''}>{drillBtn(r.reason, `reason:${r.reason}`)}</span> : '—'],
  ];
  return (
    <div className="bp-ov" onClick={onClose}>
      <aside className="bp-drawer" role="dialog" aria-modal="true" aria-label={`Bid ${r.bidNo}`} onClick={(e) => e.stopPropagation()}>
        <div className="bp-dh">
          <div><div className="bp-eyebrow">Tender record</div><h2 className="mono" style={{ margin: '2px 0 0' }}>{r.bidNo}</h2><span className="muted">{r.customer} · {r.category}</span></div>
          <button type="button" className="btn ghost sm" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="bp-db">
          <div className="row" style={{ marginBottom: 14, gap: 8 }}>
            <Link className="btn pri sm" href={`/tenders/${r.id}`}>Open bid<Arr up /></Link>
            {r.orderId && <Link className="btn sm" href={`/orders/${r.orderId}`}>Open supply order<Arr up /></Link>}
            {r.customerId && <Link className="btn sm" href={`/customers?id=${r.customerId}`}>Customer<Arr up /></Link>}
          </div>
          <div className="so-grid two">{facts.map(([l, v]) => <div key={l} className="so-fact"><span>{l}</span><b>{v}</b></div>)}</div>
          <p className="hint">Underlined values show every bid with the same value.</p>
        </div>
      </aside>
    </div>
  );
}

function Definitions({ onClose }: { onClose: () => void }) {
  const d: [string, string][] = [
    ['Date basis', 'Which date puts a bid in the selected period (default: uploaded). Bids without that date are left out.'],
    ['Decided win rate', 'Won ÷ (won + lost). Open, passed (no-bid) and cancelled bids are left out.'],
    ['Active bid pipeline', 'Quoted value of bids applied on GeM that are still open.'],
    ['Won bid value', 'Supply order value, or our final price when there is no order yet.'],
    ['Open order book', 'Value of supply orders whose delivery is not marked done.'],
    ['Receivables', 'Invoiced order value minus payments received, for unpaid invoices.'],
    ['Ageing', 'Days past the expected payment date (invoice date + 30 days when not recorded).'],
    ['On-time delivery', 'Delivered by the approved deadline (latest approved extension) ÷ delivered orders.'],
    ['Gross bid margin', 'Average of (final price − cost price) ÷ final price on won bids. Cost access only.'],
    ['TEC qualification', 'Bids qualified at the TEC ÷ bids applied on GeM.'],
  ];
  return (
    <div className="bp-ov" onClick={onClose}>
      <aside className="bp-drawer" role="dialog" aria-modal="true" aria-label="Metric definitions" onClick={(e) => e.stopPropagation()}>
        <div className="bp-dh"><h2 style={{ margin: 0 }}>Metric Definitions</h2><button type="button" className="btn ghost sm" onClick={onClose} aria-label="Close">×</button></div>
        <div className="bp-db"><div className="so-grid two">{d.map(([l, v]) => <div key={l} className="so-fact"><span>{l}</span><b style={{ fontWeight: 400 }}>{v}</b></div>)}</div></div>
      </aside>
    </div>
  );
}

function exportCsv(list: Rec[], drill: string | null) {
  const keys: (keyof Rec)[] = ['bidNo', 'uploaded', 'org', 'customer', 'category', 'owner', 'team', 'stage', 'outcome', 'quoted', 'won', 'close', 'orderNo', 'deliveryDue', 'delivered', 'invoice', 'payDue', 'paid', 'received', 'reason'];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [keys.join(','), ...list.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `insidefpv-reports${drill ? `-${drill.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}` : ''}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
