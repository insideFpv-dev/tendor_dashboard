'use client';

import { IconPlugConnected, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Field, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { placeError } from '@/lib/rules';
import { fmtDateTime } from '@/lib/ist';

interface Setting { key: string; label: string; kind: 'bool' | 'email' | 'days' | 'url' | 'text' | 'field' | 'int' | 'time' | 'weekdays'; value: string }
interface Data {
  settings: Setting[];
  calendar: { configured: boolean; enabled: boolean; sender: string; group: string; pending: number; lastError: string | null };
  erp: { configured: boolean; enabled: boolean; url: string | null };
  transit: { id: string; place: string; days: number }[];
}

const GROUPS: { title: string; intro: string; keys: string[]; test?: 'calendar' | 'erp' | 'summary' }[] = [
  {
    title: 'Google Calendar', test: 'calendar',
    intro: 'TECs and ATPs become calendar invites for the group. Needs a Google Workspace service account with domain-wide delegation, set in backend/.env.',
    keys: ['CALENDAR_SYNC_ENABLED', 'CALENDAR_SENDER', 'CALENDAR_GROUP'],
  },
  {
    title: 'ERPNext', test: 'erp',
    intro: 'The supply order’s final BOM comes from a Deliverables BOM. Needs ERPNEXT_API_KEY and ERPNEXT_API_SECRET in backend/.env.',
    keys: ['ERP_ENABLED', 'ERP_WRITE_BACK', 'ERP_SECTION_FIELD', 'ERP_BID_NO_FIELD', 'ERP_CUSTOMER_FIELD'],
  },
  { title: 'Canva and links', intro: 'The acceptance letter format, and the dashboard address used in invite links.', keys: ['CANVA_ACCEPTANCE_TEMPLATE_URL', 'APP_URL'] },
  {
    title: 'Daily Summary Email', test: 'summary',
    intro: 'Every working day: counts, bids closing in 3 days, items stuck with Tech, this week’s TECs, ATPs and ePBGs, and money. Each person only sees what their role allows; empty emails aren’t sent.',
    keys: ['DAILY_SUMMARY_ENABLED', 'DAILY_SUMMARY_TIME', 'DAILY_SUMMARY_DAYS', 'DAILY_SUMMARY_ROLES', 'DAILY_SUMMARY_SECTIONS'],
  },
  { title: 'On Hold', intro: 'When Tech puts a bid on hold without a date.', keys: ['ON_HOLD_DEFAULT_REMINDER_DAYS'] },
];

/** Admin: integrations, reminders and the transit table (credentials stay in backend/.env). */
export default function SettingsPage() {
  const { can, user } = useAuth();
  const { data, error, reload } = useLoad<Data>('/settings');
  const [values, setValues] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState('');
  const [test, setTest] = useState<Record<string, { ok: boolean; text: string }>>({});
  const edit = can('settings.edit');

  useEffect(() => {
    if (data) setValues(Object.fromEntries(data.settings.map((s) => [s.key, s.value])));
  }, [data]);

  if (error) return <div className="alert bad">{error}</div>;
  if (!data) return <div className="muted"><span className="spin" /> Loading settings…</div>;
  const byKey = new Map(data.settings.map((s) => [s.key, s]));
  const changed = data.settings.filter((s) => values[s.key] !== s.value);

  async function save() {
    setBusy('save');
    setSaved('');
    setSaveError('');
    try {
      await api('/settings', { method: 'PATCH', body: { values: Object.fromEntries(changed.map((s) => [s.key, values[s.key]])) } });
      setSaved('Saved');
      reload();
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setBusy('');
    }
  }
  async function run(kind: 'calendar' | 'erp' | 'retry' | 'summary') {
    setBusy(kind);
    try {
      if (kind === 'summary') {
        const r = await api<{ sent: boolean; empty: boolean }>('/settings/daily-summary/test', { method: 'POST' });
        setTest({ ...test, summary: { ok: r.sent || r.empty, text: r.empty ? 'Nothing to report for you today, so no email was sent.' : r.sent ? 'Today’s summary was emailed to you.' : 'The email could not be sent (check the email settings in backend/.env).' } });
      } else if (kind === 'retry') {
        await api('/settings/calendar/retry', { method: 'POST' });
        setTest({ ...test, calendar: { ok: true, text: 'Sent what was waiting. Check below for any error.' } });
        reload();
      } else {
        const r = await api<{ message: string }>(`/settings/test/${kind}`, { method: 'POST' });
        setTest({ ...test, [kind]: { ok: true, text: r.message } });
      }
    } catch (e) {
      setTest({ ...test, [kind === 'retry' ? 'calendar' : kind]: { ok: false, text: (e as Error).message } });
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <div className="ph">
        <div>
          <h1>Settings</h1>
          <p>Integrations, reminders and transit days. Passwords and API keys are never stored here: they stay in backend/.env.</p>
        </div>
        {edit && (
          <div className="row">
            {saved && !changed.length && <span className="up">{saved}</span>}
            <button type="button" className="btn pri" disabled={!changed.length || busy === 'save'} onClick={save}>{busy === 'save' && <span className="spin" />} Save changes{changed.length ? ` (${changed.length})` : ''}</button>
          </div>
        )}
      </div>
      {saveError && <div className="alert bad" role="alert">{saveError}</div>}

      <div className="g g2">
        {GROUPS.map((g) => (
          <div key={g.title} className="card">
            <h2>
              {g.title}
              {g.test === 'calendar' && <ConnState configured={data.calendar.configured} enabled={data.calendar.enabled} />}
              {g.test === 'erp' && <ConnState configured={data.erp.configured} enabled={data.erp.enabled} />}
            </h2>
            <p className="hint" style={{ marginTop: -6 }}>{g.intro}</p>
            {g.keys.map((k) => {
              const s = byKey.get(k);
              if (!s) return null;
              return s.kind === 'bool' ? (
                <div key={k} className="sw">
                  <div><b>{s.label}</b></div>
                  <button type="button" className="tg" role="switch" aria-checked={values[k] === 'true'} aria-label={s.label} disabled={!edit}
                    onClick={() => setValues({ ...values, [k]: values[k] === 'true' ? 'false' : 'true' })} />
                </div>
              ) : (
                <div key={k} style={{ marginBottom: 10 }}>
                  <Field label={s.label} value={values[k] ?? ''} onChange={(v) => setValues({ ...values, [k]: v })}
                    type={s.kind === 'email' ? 'email' : s.kind === 'url' ? 'url' : s.kind === 'time' ? 'time' : 'text'} />
                </div>
              );
            })}
            {g.test === 'erp' && data.erp.url && <p className="hint">ERPNext address: {data.erp.url}</p>}
            {g.test === 'calendar' && data.calendar.enabled && (
              <p className="hint">{data.calendar.pending ? `${data.calendar.pending} upcoming TEC/ATP not in Google yet.` : 'All upcoming TECs and ATPs are in Google Calendar.'}
                {data.calendar.lastError && <span className="down" style={{ display: 'block' }}>Last error: {data.calendar.lastError}</span>}</p>
            )}
            {g.test && edit && (
              <div className="row">
                <button type="button" className="btn sm" disabled={!!busy} onClick={() => run(g.test!)}>
                  {busy === g.test ? <span className="spin" /> : <IconPlugConnected className="i" stroke={1.8} />} {g.test === 'summary' ? 'Send me today’s summary' : 'Test connection'}
                </button>
                {g.test === 'calendar' && data.calendar.enabled && data.calendar.pending > 0 && (
                  <button type="button" className="btn sm" disabled={!!busy} onClick={() => run('retry')}>{busy === 'retry' && <span className="spin" />} Send waiting invites</button>
                )}
              </div>
            )}
            {g.test && test[g.test] && <div className={`alert ${test[g.test]!.ok ? 'good' : 'bad'}`} style={{ marginTop: 10 }}>{test[g.test]!.text}</div>}
          </div>
        ))}
      </div>

      <ReminderRules edit={edit} />
      <Transit rows={data.transit} edit={edit} onChanged={reload} />
      {user?.realRole === 'Admin' && !user.viewAs && <DeletedBids />}

      <div className="card">
        <h2>Setting Up the Connections</h2>
        <details>
          <summary>Google Calendar (service account)</summary>
          <ol className="howto">
            <li>In Google Cloud, create a service account and a JSON key; turn on the Google Calendar API for the project.</li>
            <li>In Google Admin → Security → API controls → Domain-wide delegation, add the service account’s client ID with the scope <code>https://www.googleapis.com/auth/calendar.events</code>.</li>
            <li>Copy the JSON key to the server (not into the code folder) and add <code>GOOGLE_SERVICE_ACCOUNT_FILE=/path/to/key.json</code> to backend/.env, then restart the backend.</li>
            <li>Switch the sync on here, press Test connection, then Send waiting invites.</li>
          </ol>
        </details>
        <details>
          <summary>ERPNext (API user)</summary>
          <ol className="howto">
            <li>In ERPNext, create a user for the dashboard with read access to BOM (and to the Deliverables BOMs), and write access only to the bid no. and customer fields.</li>
            <li>On that user: API Access → Generate keys. Add <code>ERPNEXT_URL</code>, <code>ERPNEXT_API_KEY</code> and <code>ERPNEXT_API_SECRET</code> to backend/.env, then restart.</li>
            <li>Check the field names above match your BOM (Section on BOM Item; bid no. and customer on BOM). On a submitted BOM those two fields need “Allow on Submit”.</li>
            <li>Switch it on here and press Test connection.</li>
          </ol>
        </details>
      </div>
    </>
  );
}

function ConnState({ configured, enabled }: { configured: boolean; enabled: boolean }) {
  if (!configured) return <span className="tag warn">Keys not in .env</span>;
  return enabled ? <span className="tag good">On</span> : <span className="tag">Off</span>;
}

function Transit({ rows, edit, onChanged }: { rows: Data['transit']; edit: boolean; onChanged: () => void }) {
  const [place, setPlace] = useState('');
  const [days, setDays] = useState('');
  const [error, setError] = useState('');
  async function add() {
    setError('');
    try {
      await api('/settings/transit', { body: { place: place.trim(), days: Number(days) } });
      setPlace('');
      setDays('');
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function remove(id: string) {
    await api(`/settings/transit/${id}`, { method: 'DELETE' }).then(onChanged).catch((e) => setError((e as Error).message));
  }
  return (
    <div className="card">
      <h2>Transit Days from Surat <small>Dispatch by = deliver by − transit days. A city is used first, then its state.</small></h2>
      <div className="tw">
        <table>
          <thead><tr><th>City or state</th><th className="num">Days</th><th style={{ width: 60 }} /></tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={3} className="muted">No places yet. Orders to places not listed get no dispatch-by date.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}><td>{r.place}</td><td className="num">{r.days}</td>
                <td>{edit && <button type="button" className="btn ghost sm" aria-label={`Remove ${r.place}`} onClick={() => remove(r.id)}><IconTrash className="i" stroke={1.8} /></button>}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <div className="row" style={{ marginTop: 14, alignItems: 'flex-end' }}>
          <Field label="City or state" value={place} onChange={setPlace} error={placeError(place)} maxLength={80} />
          <Field label="Days" type="number" min={0} max={60} value={days} onChange={setDays} />
          <button type="button" className="btn" disabled={!place.trim() || !!placeError(place) || days === '' || Number(days) < 0 || Number(days) > 60} onClick={add}>Add or update</button>
        </div>
      )}
      {error && <div className="alert bad" style={{ marginTop: 10 }}>{error}</div>}
    </div>
  );
}

interface Rule {
  event: string; label: string; escalateHint: string | null; canEscalate: boolean; hasOffsets: boolean;
  offsets: string; recipients: string[]; enabled: boolean; escalateAfterHours: number | null; escalateTo: string[];
}
const WHO: Record<string, string> = { DEFAULT: 'People on the bid', ADMIN: 'Admin', MANAGERS: 'Managers', ACCOUNTS: 'Accounts', HR: 'HR' };

/** Settings → Reminders: per event, when (e.g. 3d,1d,6h), who, and escalation (brief v2, Part F 4). */
/** Admin only: bids deleted for good (the bid and its files are gone; this record stays). */
function DeletedBids() {
  const { data, error } = useLoad<{ id: string; at: string; by: string; bidNo: string; customerName: string | null; files: number }[]>('/tenders/deleted');
  return (
    <div className="card" style={{ padding: 0 }}>
      <h2 style={{ padding: '14px 18px 0' }}>Deleted Bids <small>Only Admin sees this. The bid and its files are gone for good.</small></h2>
      {error && <div className="alert bad" style={{ margin: '0 18px 10px' }}>{error}</div>}
      {!data ? !error && <div className="muted" style={{ padding: '0 18px 14px' }}><span className="spin" /></div> : !data.length ? (
        <div className="muted" style={{ padding: '0 18px 14px' }}>No bids deleted yet.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="lv-table">
            <thead><tr><th>Bid number</th><th>Customer</th><th>Deleted by</th><th>When</th><th className="num">Files removed</th></tr></thead>
            <tbody>{data.map((r) => <tr key={r.id}><td>{r.bidNo}</td><td>{r.customerName ?? '—'}</td><td>{r.by}</td><td>{fmtDateTime(r.at)}</td><td className="num">{r.files}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ReminderRules({ edit }: { edit: boolean }) {
  const { data, error, reload } = useLoad<Rule[]>('/settings/reminders');
  const [rows, setRows] = useState<Rule[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { if (data) setRows(data); }, [data]);
  const set = (i: number, patch: Partial<Rule>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const dirty = (r: Rule) => JSON.stringify(r) !== JSON.stringify(data?.find((d) => d.event === r.event));
  const badOffsets = (s: string) => s.trim() !== '' && !/^\s*\d{1,3}\s*[dhDH]\s*(,\s*\d{1,3}\s*[dhDH]\s*)*$/.test(s);
  async function save(r: Rule) {
    setBusy(r.event);
    setMsg(null);
    try {
      await api(`/settings/reminders/${r.event}`, { method: 'PUT', body: { offsets: r.offsets, recipients: r.recipients, enabled: r.enabled, escalateAfterHours: r.canEscalate ? r.escalateAfterHours : null, escalateTo: r.escalateTo } });
      setMsg({ ok: true, text: `${r.label}: saved. New reminders follow it; ones already scheduled keep their time.` });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy('');
    }
  }
  const chips = (list: string[], on: (v: string[]) => void, disabled: boolean) => (
    <div className="chips">
      {Object.entries(WHO).map(([k, l]) => (
        <label key={k} className="row" style={{ gap: 4, fontSize: 12.5 }}>
          <input type="checkbox" disabled={disabled} checked={list.includes(k)} onChange={(e) => on(e.target.checked ? [...list, k] : list.filter((x) => x !== k))} /> {l}
        </label>
      ))}
    </div>
  );
  return (
    <div className="card" style={{ padding: 0 }}>
      <h2 style={{ padding: '14px 18px 0' }}>Reminders <small>In the app and by email. When: days (d) or hours (h) before, e.g. 3d,1d,6h</small></h2>
      {error && <div className="alert bad">{error}</div>}
      {msg && <div className={`alert ${msg.ok ? 'good' : 'bad'}`} style={{ margin: '0 18px 10px' }}>{msg.text}</div>}
      <div style={{ overflowX: 'auto' }}>
        <table className="lv-table">
          <thead><tr><th>Event</th><th style={{ width: 60 }}>On</th><th style={{ width: 150 }}>When</th><th>Who</th><th>Escalation</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.event}>
                <td className="title" style={{ whiteSpace: 'normal' }}>{r.label}</td>
                <td><input type="checkbox" aria-label={`${r.label} on`} disabled={!edit} checked={r.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} /></td>
                <td>{r.hasOffsets ? (
                  <input aria-label={`${r.label}: when`} disabled={!edit} value={r.offsets} onChange={(e) => set(i, { offsets: e.target.value })}
                    style={{ width: 130, borderColor: badOffsets(r.offsets) ? 'var(--bad)' : undefined }} />
                ) : <span className="muted">—</span>}</td>
                <td>{r.hasOffsets ? chips(r.recipients, (v) => set(i, { recipients: v }), !edit) : <span className="muted">—</span>}</td>
                <td style={{ whiteSpace: 'normal' }}>{r.canEscalate ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span><input type="number" min={1} max={720} aria-label={`${r.label}: escalate after`} disabled={!edit} value={r.escalateAfterHours ?? ''} style={{ width: 64 }}
                      onChange={(e) => set(i, { escalateAfterHours: e.target.value ? Number(e.target.value) : null })} /> <span className="hint">{r.escalateHint}</span></span>
                    {chips(r.escalateTo, (v) => set(i, { escalateTo: v }), !edit)}
                  </div>
                ) : <span className="muted">—</span>}</td>
                <td>{edit && dirty(r) && <button type="button" className="btn pri sm" disabled={busy === r.event || badOffsets(r.offsets)} onClick={() => save(r)}>Save</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

