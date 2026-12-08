'use client';

import { IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListHead } from '@/components/ListView';
import { announceSaved } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime } from '@/lib/types';
import { okToDiscard, useUnsavedPrompt } from '@/lib/unsaved';

interface ModuleDef { key: string; label: string; view: string; edit?: string; group?: string }
interface Role {
  id: string; name: string; description: string | null; isSystem: boolean; locked: boolean; twoFactor: boolean; sessionHours: number;
  userCount: number; users: { id: string; name: string; createdAt: string }[]; permissionKeys: string[];
}
interface LogRow { id: string; action: string; actor: string; roleName: string | null; userName: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string }

type Scope = 'ALL' | 'STAGE' | 'ASSIGNED' | 'OWN';
const SCOPE_KEY = { ALL: 'tenders.view', OWN: 'tenders.own_only', ASSIGNED: 'tenders.assigned' } as const;
const SCOPES: { value: Scope; label: string; help: string }[] = [
  { value: 'ALL', label: 'All records', help: 'Every bid and order, whoever owns it.' },
  { value: 'STAGE', label: 'Own, plus any at their steps', help: 'Bids they own or are part of, plus any bid waiting at a step this role can edit (e.g. Tech Manager sees every bid waiting for feasibility).' },
  { value: 'ASSIGNED', label: 'Items assigned to them', help: 'Only Tech desk items assigned to them, plus bids they are part of. Unassigned items stay with the Tech Manager.' },
  { value: 'OWN', label: 'Own and co-worker', help: 'Only bids and orders where they are owner, co-worker or on the team. Two people in this role can’t see each other’s bids.' },
];
const scopeOf = (keys: Set<string>): Scope => (keys.has(SCOPE_KEY.ALL) ? 'ALL' : keys.has(SCOPE_KEY.OWN) ? 'OWN' : keys.has(SCOPE_KEY.ASSIGNED) ? 'ASSIGNED' : 'STAGE');
const GROUPS = ['Bid flow', 'Orders', 'Records', 'Special actions', 'Admin'];
const ACTION_LABEL: Record<string, string> = {
  ROLE_CREATED: 'created role', ROLE_UPDATED: 'changed role', ROLE_DELETED: 'deleted role', USER_ROLES: 'changed the roles of',
  USER_ACTIVE: 'switched', USER_ACCESS_UNTIL: 'changed the access end date of', USER_CREATED: 'created user', BULK_OWNER: 'moved bids of',
};

/** One cell of the overview matrix, in the mockup's words. */
function cell(m: ModuleDef, r: Role): [string, string] {
  const k = new Set(r.permissionKeys);
  if (r.locked) return ['Full', 'c-full'];
  const scope = scopeOf(k);
  if (m.key === 'employee_docs') {
    if (k.has('employee_docs.edit')) return ['Full', 'c-full'];
    if (k.has('employee_docs.view')) return ['View', 'c-view'];
    return k.has('entry_pass.view') ? ['Send only', 'c-send'] : ['—', 'c-none'];
  }
  const own = scope === 'OWN' ? ' own' : '';
  if (m.edit && k.has(`${m.key}.edit`)) return scope === 'ASSIGNED' ? ['Assigned', 'c-asg'] : [`Edit${['customers', 'competitors', 'company_docs'].includes(m.key) ? '' : own}`, own && !['customers', 'competitors', 'company_docs'].includes(m.key) ? 'c-own' : 'c-edit'];
  if (k.has(`${m.key}.view`)) return m.group === 'Special actions' ? ['✓', 'c-view'] : [`View${['customers', 'competitors', 'company_docs', 'workflow_strip'].includes(m.key) ? '' : own}`, 'c-view'];
  return ['—', 'c-none'];
}

export default function RolesPage() {
  const { user, can } = useAuth();
  const admin = user?.realRole === 'Admin' && !user?.viewAs;
  const [modules, setModules] = useState<ModuleDef[]>([]);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [m, r] = await Promise.all([api<ModuleDef[]>('/modules'), api<Role[]>('/roles')]);
      setModules(m.filter((x) => x.key !== 'tenders'));
      setRoles(r);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { if (can('users.view')) load(); }, [can, load]);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('role');
    if (id) setSelected(id);
  }, []);
  function open(id: string | null) {
    setSelected(id);
    window.history.replaceState(null, '', id ? `/roles?role=${id}` : '/roles');
  }

  async function viewAs(roleId: string) {
    try {
      await api('/auth/view-as', { body: { roleId } });
      window.location.href = '/';
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  if (!can('users.view')) return <div className="alert bad">You do not have access to roles.</div>;
  if (error) return <div className="alert bad" role="alert">{error}</div>;
  if (!roles) return <div className="muted"><span className="spin" /> Loading roles…</div>;

  const role = roles.find((r) => r.id === selected) ?? (selected === 'new' ? null : undefined);
  if (selected && role !== undefined) {
    return <RoleDetail role={role} roles={roles} modules={modules} admin={admin} onBack={() => open(null)} onViewAs={viewAs}
      onSaved={async (id) => { await load(); open(id); }} onDeleted={async () => { await load(); open(null); }} />;
  }

  return (
    <>
      <ListHead title="Roles & Permissions" sub="Default is no access; a user with several roles gets the widest of them">
        {can('activity_log.view') && <button type="button" className="btn" aria-pressed={showLog} onClick={() => setShowLog(!showLog)}>Permission log</button>}
        {admin && (
          <select className="btn" aria-label="View as role" value="" onChange={(e) => e.target.value && viewAs(e.target.value)}>
            <option value="">View as role ▾</option>
            {roles.filter((r) => !r.locked).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
        {admin && <button type="button" className="btn pri" onClick={() => open('new')}><IconPlus className="i" stroke={2} /> New Role</button>}
      </ListHead>

      {showLog && <PermissionLog />}

      <div className="role-cards">
        {roles.map((r) => (
          <button key={r.id} type="button" className="card role-card" onClick={() => open(r.id)}>
            <b>{r.name}</b>
            <span>{r.userCount} user{r.userCount === 1 ? '' : 's'}{r.description ? ` · ${r.description}` : ''}</span>
          </button>
        ))}
      </div>

      <div className="legend-row">
        <span className="rc c-full">Full</span> everything
        <span className="rc c-edit">Edit</span> create and edit all
        <span className="rc c-own">Edit own</span> only bids and orders they own or co-work on
        <span className="rc c-asg">Assigned</span> only items assigned to them
        <span className="rc c-view">View</span> read only
        <span className="rc c-send">Send only</span> can send to a buyer, can&apos;t open or download
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="lv-table role-matrix">
          <thead>
            <tr><th>Module</th>{roles.map((r) => <th key={r.id} style={{ textAlign: 'center' }}><button type="button" className="link" onClick={() => open(r.id)}>{r.name}</button></th>)}</tr>
          </thead>
          <tbody>
            {GROUPS.map((g) => {
              const ms = modules.filter((m) => m.group === g && m.key !== 'entry_pass');
              if (!ms.length) return null;
              return (
                <FragmentRows key={g} title={g} span={roles.length + 1}>
                  {ms.map((m) => (
                    <tr key={m.key}>
                      <td title={m.view}>{m.label}</td>
                      {roles.map((r) => { const [l, c] = cell(m, r); return <td key={r.id} style={{ textAlign: 'center' }}><span className={`rc ${c}`}>{l}</span></td>; })}
                    </tr>
                  ))}
                </FragmentRows>
              );
            })}
            <tr className="grp"><td colSpan={roles.length + 1}>Login</td></tr>
            <tr><td>Two-step login</td>{roles.map((r) => <td key={r.id} style={{ textAlign: 'center' }}>{r.twoFactor ? <span className="rc c-full">Required</span> : <span className="rc c-none">Optional</span>}</td>)}</tr>
            <tr><td>Session timeout</td>{roles.map((r) => <td key={r.id} style={{ textAlign: 'center' }} className="muted">{r.sessionHours} h</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="hint">Every rule is checked by the API, not only by hiding buttons: lists, search, exports, emails, notifications and file links all follow it. Changing a role is logged with who, when, before and after.</p>
    </>
  );
}

function FragmentRows({ title, span, children }: { title: string; span: number; children: React.ReactNode }) {
  return <><tr className="grp"><td colSpan={span}>{title}</td></tr>{children}</>;
}

function RoleDetail({ role, roles, modules, admin, onBack, onSaved, onDeleted, onViewAs }: {
  role: Role | null; roles: Role[]; modules: ModuleDef[]; admin: boolean;
  onBack: () => void; onSaved: (id: string) => void; onDeleted: () => void; onViewAs: (id: string) => void;
}) {
  const locked = !!role?.locked;
  const editable = admin && !locked;
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [keys, setKeys] = useState<Set<string>>(new Set(role?.permissionKeys ?? []));
  const [twoFactor, setTwoFactor] = useState(role?.twoFactor ?? false);
  const [hours, setHours] = useState(String(role?.sessionHours ?? 8));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const initial = useMemo(() => JSON.stringify([role?.name ?? '', role?.description ?? '', [...(role?.permissionKeys ?? [])].sort(), role?.twoFactor ?? false, String(role?.sessionHours ?? 8)]), [role]);
  const dirty = editable && JSON.stringify([name, description, [...keys].sort(), twoFactor, hours]) !== initial;
  useUnsavedPrompt(dirty);
  const scope = scopeOf(keys);

  function toggle(k: string, on: boolean) {
    const next = new Set(keys);
    if (on) { next.add(k); if (k.endsWith('.edit')) next.add(k.replace(/\.edit$/, '.view')); }
    else { next.delete(k); if (k.endsWith('.view')) next.delete(k.replace(/\.view$/, '.edit')); }
    setKeys(next);
  }
  function setScope(s: Scope) {
    const next = new Set(keys);
    Object.values(SCOPE_KEY).forEach((k) => next.delete(k));
    if (s !== 'STAGE') next.add(SCOPE_KEY[s]);
    setKeys(next);
  }
  function duplicate() {
    setName(`${role?.name ?? 'Role'} copy`);
    window.history.replaceState(null, '', '/roles?role=new');
    // a copy is saved as a new role
    setCopy(true);
  }
  const [copy, setCopy] = useState(false);
  const isNew = !role || copy;

  async function save() {
    setBusy(true);
    setError('');
    const body = locked && !copy
      ? { twoFactor, sessionHours: Number(hours) } // Admin's permissions are fixed; only its login settings change
      : { name: name.trim(), description: description.trim() || undefined, permissionKeys: [...keys], twoFactor, sessionHours: Number(hours) };
    try {
      const r = isNew ? await api<{ id: string }>('/roles', { body }) : await api<{ id: string }>(`/roles/${role!.id}`, { method: 'PATCH', body });
      announceSaved(isNew ? 'Role created' : 'Role saved');
      onSaved(r.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!role || !window.confirm(`Delete the role "${role.name}"?`)) return;
    try {
      await api(`/roles/${role.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const on = (k: string) => locked || keys.has(k);
  const vis = (k: string, hidden = 'Hidden'): [string, string] => (on(k) ? ['Visible', 'st-green'] : [hidden, 'st-red']);
  const field: [string, [string, string]][] = [
    ['Cost price, BOM cost', vis('costing.view')],
    ['Margin (₹ and %)', vis('costing.view')],
    ['Quoted and final prices', on('final_prices.view') ? (scope === 'OWN' ? ['Own only', 'st-orange'] : ['Visible', 'st-green']) : ['Hidden', 'st-red']],
    ['Customer contacts (phone)', vis('customers.view')],
    ['Aadhaar file', on('employee_docs.view') ? ['Visible', 'st-green'] : on('entry_pass.view') ? ['Send only', 'st-orange'] : ['Hidden', 'st-red']],
    ['Payment amounts and UTR', on('payment.edit') ? ['Edit', 'st-green'] : on('payment.view') ? ['Read only', 'st-grey'] : ['Hidden', 'st-red']],
  ];
  const workMods = modules.filter((m) => m.group !== 'Special actions');
  const special = modules.filter((m) => m.group === 'Special actions' || m.key === 'entry_pass');

  return (
    <>
      <div className="lv-head">
        <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
          <button type="button" className="btn ghost sm" onClick={() => okToDiscard(dirty) && onBack()}>← Roles</button>
          <h1>{isNew ? (copy ? `New Role (copy of ${role?.name})` : 'New Role') : `Role: ${role!.name}`}</h1>
          <span className="muted" style={{ fontSize: 13 }}>{locked ? 'Admin always has every permission' : 'Changes apply on the next page load and are logged'}</span>
        </div>
        <div className="row">
          {admin && role && !locked && !copy && <button type="button" className="btn" onClick={() => onViewAs(role.id)}>View as {role.name}</button>}
          {admin && role && !copy && <button type="button" className="btn" onClick={duplicate}>Duplicate role</button>}
          {admin && role && !role.isSystem && !copy && <button type="button" className="btn ghost" onClick={remove}>Delete</button>}
          {(editable || (admin && copy)) && <button type="button" className="btn pri" disabled={busy || name.trim().length < 2 || (!dirty && !isNew)} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}
        </div>
      </div>
      {error && <div className="alert bad" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

      {isNew && (
        <div className="card">
          <div className="form">
            <div className="field"><label className="req" htmlFor="rn">Role name</label><input id="rn" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label htmlFor="rd">Description</label><input id="rd" value={description} maxLength={120} placeholder="e.g. own bids" onChange={(e) => setDescription(e.target.value)} /></div>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 0 }}>
        <h2 style={{ padding: '14px 18px 0' }}>Module Permissions <small>Edit includes View · scope below decides whose records</small></h2>
        <table className="lv-table">
          <thead><tr><th>Module</th><th>What View allows</th><th style={{ width: 70, textAlign: 'center' }}>View</th><th style={{ width: 70, textAlign: 'center' }}>Edit</th></tr></thead>
          <tbody>
            {['Bid flow', 'Orders', 'Records', 'Admin'].map((g) => (
              <FragmentRows key={g} title={g} span={4}>
                {workMods.filter((m) => m.group === g && m.key !== 'entry_pass').map((m) => (
                  <tr key={m.key}>
                    <td className="title">{m.label}</td>
                    <td className="muted" style={{ whiteSpace: 'normal' }}>{m.view}{m.edit ? <><br /><span className="hint">Edit: {m.edit}</span></> : null}</td>
                    <td style={{ textAlign: 'center' }}><input type="checkbox" aria-label={`${m.label} view`} disabled={!editable && !copy} checked={on(`${m.key}.view`)} onChange={(e) => toggle(`${m.key}.view`, e.target.checked)} /></td>
                    <td style={{ textAlign: 'center' }}>{m.edit ? <input type="checkbox" aria-label={`${m.label} edit`} disabled={!editable && !copy} checked={on(`${m.key}.edit`)} onChange={(e) => toggle(`${m.key}.edit`, e.target.checked)} /> : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </FragmentRows>
            ))}
          </tbody>
        </table>
      </div>

      <div className="g g3">
        <div className="card">
          <h2>Field Visibility</h2>
          <p className="hint" style={{ marginTop: -6 }}>Level 1 fields (cost price, BOM cost, margin) are removed from API responses, lists, exports and emails for roles without &quot;3 · Cost price&quot; View.</p>
          <dl className="kv">{field.map(([l, [v, c]]) => <div key={l}><dt>{l}</dt><dd><span className={`st ${c}`}>{v}</span></dd></div>)}</dl>
        </div>
        <div className="card">
          <h2>Record Scope</h2>
          {locked ? <p className="muted">All records.</p> : SCOPES.map((s) => (
            <label key={s.value} className="scope-opt">
              <input type="radio" name="scope" disabled={!editable && !copy} checked={scope === s.value} onChange={() => setScope(s.value)} />
              <span><b>{s.label}</b><span className="hint">{s.help}</span></span>
            </label>
          ))}
          <p className="hint">Lists, counts, calendar, reports and search all follow the scope. Supply orders follow their bid.</p>
        </div>
        <div className="card">
          <h2>Special Actions</h2>
          {special.map((m) => (
            <label key={m.key} className="sp-opt">
              <span>{m.key === 'entry_pass' ? 'Send attendee ID for a gate pass' : m.label}</span>
              <input type="checkbox" disabled={!editable && !copy} checked={on(`${m.key}.view`)} onChange={(e) => toggle(`${m.key}.view`, e.target.checked)} />
            </label>
          ))}
        </div>
      </div>

      <div className="g g3">
        <div className="card">
          <h2>Login and Session</h2>
          <label className="sp-opt"><span>Two-step login (code by email)</span><input type="checkbox" disabled={!admin} checked={twoFactor} onChange={(e) => setTwoFactor(e.target.checked)} /></label>
          <div className="sp-opt">
            <span>Session timeout</span>
            <span><input type="number" min={1} max={720} disabled={!admin} value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: 70 }} /> hours</span>
          </div>
          <div className="sp-opt"><span>Temporary access</span><span className="muted">Set an end date per user on <Link href="/users">Users</Link></span></div>
          {locked && admin && (
            <div className="row end"><button type="button" className="btn sm" disabled={busy || (twoFactor === role!.twoFactor && hours === String(role!.sessionHours))} onClick={save}>Save login settings</button></div>
          )}
        </div>
        <div className="card">
          <h2>Users with This Role · {role?.userCount ?? 0}</h2>
          {role?.users.length ? (
            <ul className="act" style={{ borderLeft: 0, paddingLeft: 0 }}>
              {role.users.map((u) => <li key={u.id}><b>{u.name}</b> <span className="muted">· since {fmtDate(u.createdAt)}</span></li>)}
            </ul>
          ) : <p className="muted" style={{ margin: 0 }}>No one yet.</p>}
          <p style={{ marginBottom: 0 }}><Link className="ul" href="/users">+ Add or change users</Link></p>
        </div>
        <div className="card">
          <h2>Activity</h2>
          {role && !copy ? <PermissionLog roleId={role.id} compact /> : <p className="muted" style={{ margin: 0 }}>Shown once the role is saved.</p>}
        </div>
      </div>
    </>
  );
}

function PermissionLog({ roleId, compact }: { roleId?: string; compact?: boolean }) {
  const { can } = useAuth();
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!can('activity_log.view')) return;
    api<LogRow[]>(`/permission-log${roleId ? `?roleId=${roleId}` : ''}`).then(setRows).catch((e) => setError((e as Error).message));
  }, [roleId, can]);
  if (!can('activity_log.view')) return <p className="muted" style={{ margin: 0 }}>Needs the Activity and permission log permission.</p>;
  const what = (r: LogRow) => {
    const a = r.after ?? {}, b = r.before ?? {};
    const parts: string[] = [];
    if (Array.isArray(a.added) && a.added.length) parts.push(`added ${(a.added as string[]).join(', ')}`);
    if (Array.isArray(b.removed) && b.removed.length) parts.push(`removed ${(b.removed as string[]).join(', ')}`);
    for (const k of ['role', 'extraRoles', 'isActive', 'accessUntil', 'twoFactor', 'sessionHours', 'name']) {
      if (k in a || k in b) parts.push(`${k}: ${JSON.stringify(b[k] ?? '—')} → ${JSON.stringify(a[k] ?? '—')}`);
    }
    return parts.join(' · ');
  };
  const body = (
    <>
      {error && <div className="alert bad">{error}</div>}
      {rows && !rows.length && <p className="muted" style={{ margin: 0 }}>No changes logged yet.</p>}
      <ul className="act">
        {(rows ?? []).slice(0, compact ? 12 : 300).map((r) => (
          <li key={r.id}>
            <b>{r.actor}</b> {ACTION_LABEL[r.action] ?? r.action.toLowerCase()} <b>{r.roleName ?? r.userName ?? ''}</b>
            {what(r) && <span className="muted"> · {what(r)}</span>} · <span className="muted">{fmtDateTime(r.at)}</span>
          </li>
        ))}
      </ul>
    </>
  );
  return compact ? body : <div className="card"><h2>Permission Log <small>Read-only · who, when, before and after</small></h2>{body}</div>;
}
