'use client';

import { IconArrowLeft, IconChevronRight, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { announceSaved, Dialog } from '@/components/ui';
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
  { value: 'OWN', label: 'Own and team member', help: 'Only bids and orders where they are owner or a team member. Two people in this role can’t see each other’s bids.' },
];
const scopeOf = (keys: Set<string>): Scope => (keys.has(SCOPE_KEY.ALL) ? 'ALL' : keys.has(SCOPE_KEY.OWN) ? 'OWN' : keys.has(SCOPE_KEY.ASSIGNED) ? 'ASSIGNED' : 'STAGE');
const GROUPS = ['Bid flow', 'Orders', 'Records', 'Special actions', 'Admin'];
/** "Bid flow" → "Bid Flow" (headers in title case) */
const tcase = (g: string) => g.replace(/\b\w/g, (c) => c.toUpperCase());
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
  if (k.has(`${m.key}.view`)) return m.group === 'Special actions' ? ['✓', 'c-view'] : [`View${['customers', 'competitors', 'company_docs'].includes(m.key) ? '' : own}`, 'c-view'];
  return ['—', 'c-none'];
}

export default function RolesPage() {
  const { user, can } = useAuth();
  const admin = user?.realRole === 'Admin' && !user?.viewAs;
  const [modules, setModules] = useState<ModuleDef[]>([]);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [compare, setCompare] = useState(false);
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
    return <RoleDetail key={selected} role={role} modules={modules} admin={admin} onBack={() => open(null)} onViewAs={viewAs}
      onSaved={async (id) => { await load(); open(id); }} onDeleted={async (name) => { await load(); open(null); announceSaved(`Role ${name} deleted`); }} />;
  }

  const counted = modules.filter((m) => m.group !== 'Special actions');
  const access = (r: Role) => {
    if (r.locked) return 'Full access';
    const k = new Set(r.permissionKeys);
    const n = counted.filter((m) => k.has(`${m.key}.view`)).length;
    return `${SCOPES.find((x) => x.value === scopeOf(k))!.label} · ${n} of ${counted.length} areas`;
  };

  return (
    <div className="sp-page">
      <div className="sp-head">
        <h1>Roles</h1>
        <div className="row">
          {can('activity_log.view') && <button type="button" className="btn" aria-pressed={showLog} onClick={() => setShowLog(!showLog)}>Permission Log</button>}
          <button type="button" className="btn" aria-pressed={compare} onClick={() => setCompare(!compare)}>Compare Roles</button>
          {admin && <button type="button" className="btn pri" onClick={() => open('new')}><IconPlus className="i" stroke={2} /> Add Role</button>}
        </div>
      </div>

      {showLog && <PermissionLog />}

      <div className="sp-card p0">
        <table className="sp-table">
          <thead><tr><th>Role</th><th>Users</th><th>Access</th><th aria-label="Open" /></tr></thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.id} tabIndex={0} onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <td><b>{r.name}</b>{r.description && <div className="muted">{r.description}</div>}</td>
                <td>
                  <span className="sp-avs">{r.users.slice(0, 4).map((u) => <span key={u.id} className="av" title={u.name}>{u.name.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()}</span>)}</span>
                  <span className="muted">{r.userCount || 'None'}</span>
                </td>
                <td className="muted">{access(r)}</td>
                <td className="sp-go"><IconChevronRight className="i" stroke={1.8} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {compare && <RoleMatrix roles={roles} modules={modules} onOpen={open} />}
      <p className="hint">The API checks every rule, not only the buttons. Every change is logged with who, when, before and after.</p>
    </div>
  );
}

function RoleMatrix({ roles, modules, onOpen }: { roles: Role[]; modules: ModuleDef[]; onOpen: (id: string) => void }) {
  return (
    <div className="sp-card p0" style={{ overflowX: 'auto' }}>
      <table className="lv-table role-matrix">
        <thead>
          <tr><th>Area</th>{roles.map((r) => <th key={r.id} style={{ textAlign: 'center' }}><button type="button" className="link" onClick={() => onOpen(r.id)}>{r.name}</button></th>)}</tr>
        </thead>
        <tbody>
          {GROUPS.map((g) => {
            const ms = modules.filter((m) => m.group === g && m.key !== 'entry_pass');
            if (!ms.length) return null;
            return (
              <FragmentRows key={g} title={tcase(g)} span={roles.length + 1}>
                {ms.map((m) => (
                  <tr key={m.key}>
                    <td title={m.view}>{m.label}</td>
                    {roles.map((r) => { const [l, c] = cell(m, r); return <td key={r.id} style={{ textAlign: 'center' }}><span className={`rc ${c}`}>{l}</span></td>; })}
                  </tr>
                ))}
              </FragmentRows>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FragmentRows({ title, span, children }: { title: string; span: number; children: React.ReactNode }) {
  return <><tr className="grp"><td colSpan={span}>{title}</td></tr>{children}</>;
}

/** A group of areas with a select-all checkbox, like Shopify's permission lists. Edit is a nested checkbox under View. */
function PermGroup({ title, mods, on, toggle, disabled }: { title: string; mods: ModuleDef[]; on: (k: string) => boolean; toggle: (k: string, v: boolean) => void; disabled: boolean }) {
  const [openG, setOpenG] = useState(true);
  const n = mods.filter((m) => on(`${m.key}.view`)).length;
  const all = n === mods.length;
  const ref = useCallback((el: HTMLInputElement | null) => { if (el) el.indeterminate = n > 0 && !all; }, [n, all]);
  function setAll(v: boolean) {
    for (const m of mods) {
      if (v) { if (!on(`${m.key}.view`)) toggle(`${m.key}.view`, true); }
      else if (on(`${m.key}.view`)) toggle(`${m.key}.view`, false);
    }
  }
  return (
    <div className="sp-grp">
      <div className="sp-grp-h">
        <label className="sp-chk"><input ref={ref} type="checkbox" disabled={disabled} checked={all} onChange={(e) => setAll(e.target.checked)} /><b>{title}</b></label>
        <span className="muted">{n} of {mods.length}</span>
        <button type="button" className="sp-tg" aria-expanded={openG} aria-label={`${openG ? 'Hide' : 'Show'} ${title}`} onClick={() => setOpenG(!openG)}><IconChevronRight className="i" stroke={1.8} /></button>
      </div>
      {openG && (
        <ul className="sp-list">
          {mods.map((m) => (
            <li key={m.key}>
              <label className="sp-chk">
                <input type="checkbox" disabled={disabled} checked={on(`${m.key}.view`)} onChange={(e) => toggle(`${m.key}.view`, e.target.checked)} />
                <span>{m.key === 'entry_pass' ? 'Send Attendee ID for a Gate Pass' : m.label}<small>{m.view}</small></span>
              </label>
              {m.edit && on(`${m.key}.view`) && (
                <label className="sp-chk sp-sub">
                  <input type="checkbox" disabled={disabled} checked={on(`${m.key}.edit`)} onChange={(e) => toggle(`${m.key}.edit`, e.target.checked)} />
                  <span>Can edit<small>{m.edit}</small></span>
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoleDetail({ role, modules, admin, onBack, onSaved, onDeleted, onViewAs }: {
  role: Role | null; modules: ModuleDef[]; admin: boolean;
  onBack: () => void; onSaved: (id: string) => void; onDeleted: (name: string) => void; onViewAs: (id: string) => void;
}) {
  const locked = !!role?.locked;
  const [copy, setCopy] = useState(false);
  const isNew = !role || copy;
  const editable = admin && (!locked || copy);
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [keys, setKeys] = useState<Set<string>>(new Set(role?.permissionKeys ?? []));
  const [twoFactor, setTwoFactor] = useState(role?.twoFactor ?? false);
  const [hours, setHours] = useState(String(role?.sessionHours ?? 8));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const initialState = () => JSON.stringify([role?.name ?? '', role?.description ?? '', [...(role?.permissionKeys ?? [])].sort(), role?.twoFactor ?? false, String(role?.sessionHours ?? 8)]);
  const initial = useMemo(initialState, [role]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = admin && (copy || JSON.stringify([name, description, [...keys].sort(), twoFactor, hours]) !== initial);
  useUnsavedPrompt(dirty);
  const scope = scopeOf(keys);

  function toggle(k: string, v: boolean) {
    setKeys((prev) => {
      const next = new Set(prev);
      if (v) { next.add(k); if (k.endsWith('.edit')) next.add(k.replace(/\.edit$/, '.view')); }
      else { next.delete(k); if (k.endsWith('.view')) next.delete(k.replace(/\.view$/, '.edit')); }
      return next;
    });
  }
  function setScope(s: Scope) {
    const next = new Set(keys);
    Object.values(SCOPE_KEY).forEach((k) => next.delete(k));
    if (s !== 'STAGE') next.add(SCOPE_KEY[s]);
    setKeys(next);
  }
  function discard() {
    if (copy) { setCopy(false); window.history.replaceState(null, '', `/roles?role=${role!.id}`); }
    setName(role?.name ?? ''); setDescription(role?.description ?? ''); setKeys(new Set(role?.permissionKeys ?? []));
    setTwoFactor(role?.twoFactor ?? false); setHours(String(role?.sessionHours ?? 8)); setError('');
    if (!role) onBack();
  }
  function duplicate() {
    setName(`${role?.name ?? 'Role'} copy`);
    if (locked) setKeys(new Set(modules.flatMap((m) => [`${m.key}.view`, ...(m.edit ? [`${m.key}.edit`] : [])]).concat(SCOPE_KEY.ALL)));
    window.history.replaceState(null, '', '/roles?role=new');
    setCopy(true);
  }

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
    if (!role) return;
    setBusy(true);
    try {
      await api(`/roles/${role.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      onDeleted(role.name);
    } catch (e) {
      setError((e as Error).message);
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  const on = (k: string) => (locked && !copy) || keys.has(k);
  const vis = (k: string, hidden = 'Hidden'): [string, string] => (on(k) ? ['Visible', 'st-green'] : [hidden, 'st-red']);
  const field: [string, [string, string]][] = [
    ['Cost price, BOM cost, margin', vis('costing.view')],
    ['Quoted and final prices', on('final_prices.view') ? (scope === 'OWN' ? ['Own only', 'st-orange'] : ['Visible', 'st-green']) : ['Hidden', 'st-red']],
    ['Customer phone numbers', vis('customers.view')],
    ['Aadhaar files', on('employee_docs.view') ? ['Visible', 'st-green'] : on('entry_pass.view') ? ['Send only', 'st-orange'] : ['Hidden', 'st-red']],
    ['Payment amounts and UTR', on('payment.edit') ? ['Edit', 'st-green'] : on('payment.view') ? ['Read only', 'st-grey'] : ['Hidden', 'st-red']],
  ];
  const groupMods = (g: string) => modules.filter((m) => m.group === g);
  const title = isNew ? (copy ? `Copy of ${role?.name}` : 'Add Role') : role!.name;
  const canSave = editable || (admin && locked);

  return (
    <div className="sp-page">
      {dirty && canSave && (
        <div className="sp-savebar" role="region" aria-label="Unsaved changes">
          <span>Unsaved changes</span>
          <div className="row">
            <button type="button" className="btn" onClick={discard} disabled={busy}>Discard</button>
            <button type="button" className="btn pri" disabled={busy || name.trim().length < 2} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}
      <div className="sp-head">
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="sp-back" aria-label="Back to roles" onClick={() => okToDiscard(dirty) && onBack()}><IconArrowLeft className="i" stroke={2} /></button>
          <h1>{title}</h1>
          {role?.isSystem && !copy && <span className="pill p-mute">Built-in</span>}
        </div>
        <div className="row">
          {admin && role && !locked && !copy && <button type="button" className="btn" onClick={() => onViewAs(role.id)}>View as {role.name}</button>}
          {admin && role && !copy && <button type="button" className="btn" onClick={duplicate}>Duplicate</button>}
        </div>
      </div>
      {error && <div className="alert bad" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="sp-layout">
        <div className="sp-main">
          <section className="sp-card">
            <h2>Details</h2>
            <div className="field"><label className="req" htmlFor="rn">Name</label>
              <input id="rn" value={name} maxLength={60} disabled={!editable || (!!role?.isSystem && !copy)} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field"><label htmlFor="rd">Description</label>
              <input id="rd" value={description} maxLength={120} disabled={!editable} placeholder="What this role is for" onChange={(e) => setDescription(e.target.value)} />
            </div>
          </section>

          <section className="sp-card p0">
            <div className="sp-card-h"><h2>Permissions</h2>{locked && !copy && <span className="muted">Admin always has every permission</span>}</div>
            {[...GROUPS].map((g) => {
              const mods = groupMods(g);
              return mods.length ? <PermGroup key={g} title={tcase(g)} mods={mods} on={on} toggle={toggle} disabled={!editable} /> : null;
            })}
          </section>

          {admin && role && !locked && !copy && (
            <div className="sp-danger">
              <button type="button" className="btn danger-o" onClick={() => setConfirmDelete(true)}>Delete Role</button>
            </div>
          )}
        </div>

        <aside className="sp-side">
          <section className="sp-card">
            <h2>Which Records</h2>
            {locked && !copy ? <p className="muted" style={{ margin: 0 }}>All records.</p> : SCOPES.map((s) => (
              <label key={s.value} className="sp-radio">
                <input type="radio" name="scope" disabled={!editable} checked={scope === s.value} onChange={() => setScope(s.value)} />
                <span>{s.label}<small>{s.help}</small></span>
              </label>
            ))}
          </section>

          <section className="sp-card">
            <h2>Login</h2>
            <label className="sp-chk"><input type="checkbox" disabled={!admin} checked={twoFactor} onChange={(e) => setTwoFactor(e.target.checked)} /><span>Two-step login<small>Code by email at sign-in</small></span></label>
            <div className="sp-inline">
              <label htmlFor="sh">Sign out after</label>
              <span><input id="sh" type="number" min={1} max={720} disabled={!admin} value={hours} onChange={(e) => setHours(e.target.value)} /> hours</span>
            </div>
          </section>

          <section className="sp-card">
            <h2>Sensitive Data</h2>
            <dl className="sp-kv">{field.map(([l, [v, c]]) => <div key={l}><dt>{l}</dt><dd><span className={`st ${c}`}>{v}</span></dd></div>)}</dl>
          </section>

          <section className="sp-card">
            <div className="sp-card-h0"><h2>Users · {role && !copy ? role.userCount : 0}</h2><Link className="ul" href="/users">Manage</Link></div>
            {role && !copy && role.users.length ? (
              <ul className="sp-users">{role.users.map((u) => <li key={u.id}>{u.name}<span className="muted">since {fmtDate(u.createdAt)}</span></li>)}</ul>
            ) : <p className="muted" style={{ margin: 0 }}>No one yet.</p>}
          </section>

          {role && !copy && (
            <section className="sp-card">
              <h2>Activity</h2>
              <PermissionLog roleId={role.id} compact />
            </section>
          )}
        </aside>
      </div>

      {confirmDelete && role && (
        <Dialog title={`Delete ${role.name}?`} onClose={() => setConfirmDelete(false)}>
          <p style={{ marginTop: 0 }}>This can&apos;t be undone. People who have it as an extra role lose it.</p>
          {role.userCount > 0 && <p className="muted">{role.userCount} {role.userCount === 1 ? 'person has' : 'people have'} this role. Anyone with it as their main role needs another role first, on Users.</p>}
          <div className="row end">
            <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button type="button" className="btn danger" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete Role'}</button>
          </div>
        </Dialog>
      )}
    </div>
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
