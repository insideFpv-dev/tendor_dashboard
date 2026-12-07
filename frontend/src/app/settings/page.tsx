'use client';

import { IconPlugConnected, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Field, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { placeError } from '@/lib/rules';

interface Setting { key: string; label: string; kind: 'bool' | 'email' | 'days' | 'url' | 'text' | 'field' | 'int'; value: string }
interface Data {
  settings: Setting[];
  calendar: { configured: boolean; enabled: boolean; sender: string; group: string; pending: number; lastError: string | null };
  erp: { configured: boolean; enabled: boolean; url: string | null };
  transit: { id: string; place: string; days: number }[];
}

const GROUPS: { title: string; intro: string; keys: string[]; test?: 'calendar' | 'erp' }[] = [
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
    title: 'Reminders', intro: 'Days before each date when people get a reminder. Several values: separate with commas, e.g. 3,1.',
    keys: ['BID_END_REMINDER_DAYS', 'PREBID_REMINDER_DAYS', 'TEC_REMINDER_DAYS', 'ATP_REMINDER_DAYS', 'DELIVER_BY_REMINDER_DAYS', 'ON_HOLD_DEFAULT_REMINDER_DAYS'],
  },
];

/** Admin: integrations, reminders and the transit table (credentials stay in backend/.env). */
export default function SettingsPage() {
  const { can } = useAuth();
  const { data, error, reload } = useLoad<Data>('/settings');
  const [values, setValues] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState('');
  const [test, setTest] = useState<Record<string, { ok: boolean; text: string }>>({});
  const edit = can('users.edit');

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
  async function run(kind: 'calendar' | 'erp' | 'retry') {
    setBusy(kind);
    try {
      if (kind === 'retry') {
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
                    type={s.kind === 'email' ? 'email' : s.kind === 'url' ? 'url' : 'text'} />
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
                  {busy === g.test ? <span className="spin" /> : <IconPlugConnected className="i" stroke={1.8} />} Test connection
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

      <Transit rows={data.transit} edit={edit} onChanged={reload} />

      <div className="card">
        <h2>Setting up the connections</h2>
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
      <h2>Transit days from Surat <small>Dispatch by = deliver by − transit days. A city is used first, then its state.</small></h2>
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
