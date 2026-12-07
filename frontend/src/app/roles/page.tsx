'use client';

import { IconCheck, IconLock, IconPlus, IconShieldLock, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { okToDiscard, useUnsavedPrompt } from '@/lib/unsaved';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface ModuleDef { key: string; label: string; view: string; edit?: string }
interface Role {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  locked: boolean;
  userCount: number;
  permissionKeys: string[];
}

const NEW = '__new__';

// Which tenders a role can see (stored as permissions: tenders.view = all, tenders.own_only = own only)
type Scope = 'ALL' | 'STAGE' | 'OWN';
const SCOPES: { value: Scope; label: string; help: string }[] = [
  { value: 'ALL', label: 'All tenders', help: 'Every tender, whoever owns it.' },
  { value: 'STAGE', label: 'Their own + any at their stages', help: 'Tenders they own or are part of, plus any tender waiting at a stage this role can edit (e.g. Tech sees every bid waiting for review).' },
  { value: 'OWN', label: 'Only their own', help: 'Only tenders they own or are part of (project team, pre-bid or TEC attendee). Two people in this role can’t see each other’s bids.' },
];

/** Admin: choose, module by module, what each role can View and Edit across the bid flow. */
export default function RolesPage() {
  const { user, can } = useAuth();
  const canEdit = can('users.edit');
  const [modules, setModules] = useState<ModuleDef[]>([]);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const [template, setTemplate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (selectId?: string) => {
    try {
      const [m, r] = await Promise.all([api<ModuleDef[]>('/modules'), api<Role[]>('/roles')]);
      setModules(m);
      setRoles(r);
      const pick = r.find((x) => x.id === selectId) ?? r.find((x) => !x.locked) ?? r[0];
      if (pick) applyRole(pick); // after loading or saving: no unsaved-changes question
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (can('users.view')) load();
  }, [can, load]);

  function choose(r: Role) {
    if (r.id !== selected && !okToDiscard(unsaved)) return;
    applyRole(r);
  }

  function applyRole(r: Role) {
    setSelected(r.id);
    setName(r.name);
    setKeys(new Set(r.permissionKeys));
    setError('');
  }

  function startNew() {
    if (!okToDiscard(unsaved)) return;
    setSelected(NEW);
    setName('');
    setKeys(new Set());
    setTemplate('');
    setNotice('');
    setError('');
  }

  const role = roles?.find((r) => r.id === selected) ?? null;
  const isNew = selected === NEW;
  const locked = !!role?.locked || !canEdit;
  const gridModules = modules.filter((m) => m.key !== 'tenders'); // 'All tenders' is the visibility choice above the grid

  const dirty = useMemo(() => {
    if (isNew) return true;
    if (!role) return false;
    const a = [...keys].sort().join(',');
    const b = [...role.permissionKeys].sort().join(',');
    return a !== b || name.trim() !== role.name;
  }, [isNew, role, keys, name]);
  // Something the user would lose: an edited role, or a new role with anything filled in
  const unsaved = !locked && (isNew ? !!name.trim() || keys.size > 0 : dirty);
  useUnsavedPrompt(unsaved);

  // Edit implies View; turning View off also turns Edit off
  function toggle(mod: string, action: 'view' | 'edit') {
    if (locked) return;
    const next = new Set(keys);
    const v = `${mod}.view`;
    const e = `${mod}.edit`;
    if (action === 'view') {
      if (next.has(v)) { next.delete(v); next.delete(e); } else next.add(v);
    } else {
      if (next.has(e)) next.delete(e); else { next.add(e); next.add(v); }
    }
    setKeys(next);
  }

  const scope: Scope = keys.has('tenders.view') ? 'ALL' : keys.has('tenders.own_only') ? 'OWN' : 'STAGE';
  function setScope(v: Scope) {
    if (locked) return;
    const next = new Set(keys);
    next.delete('tenders.view');
    next.delete('tenders.own_only');
    if (v === 'ALL') next.add('tenders.view');
    if (v === 'OWN') next.add('tenders.own_only');
    setKeys(next);
  }

  function setAll(action: 'view' | 'edit', on: boolean) {
    if (locked) return;
    const next = new Set(keys);
    for (const m of gridModules) {
      if (action === 'edit' && !m.edit) continue;
      const k = `${m.key}.${action}`;
      if (on) { next.add(k); next.add(`${m.key}.view`); } else { next.delete(k); if (action === 'view') next.delete(`${m.key}.edit`); }
    }
    setKeys(next);
  }

  function applyTemplate(id: string) {
    setTemplate(id);
    const r = roles?.find((x) => x.id === id);
    setKeys(new Set(r ? r.permissionKeys : []));
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      if (isNew) {
        const created = await api<{ id: string }>('/roles', { body: { name: name.trim(), permissionKeys: [...keys] } });
        setNotice(`Role “${name.trim()}” created. Assign people to it on the Users page.`);
        await load(created.id);
      } else if (role) {
        await api(`/roles/${role.id}`, {
          method: 'PATCH',
          body: { ...(role.isSystem ? {} : { name: name.trim() }), permissionKeys: [...keys] },
        });
        setNotice(`Saved. Everyone in “${name.trim()}” has the new access from their next page load.`);
        await load(role.id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!role) return;
    setBusy(true);
    setError('');
    try {
      await api(`/roles/${role.id}`, { method: 'DELETE' });
      setNotice(`Role “${role.name}” deleted.`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (user && !can('users.view')) {
    return <div className="alert warn" role="alert">You don’t have access to Roles & permissions.</div>;
  }

  const editable = gridModules.filter((m) => m.edit);
  const allView = gridModules.length > 0 && gridModules.every((m) => keys.has(`${m.key}.view`));
  const allEdit = editable.length > 0 && editable.every((m) => keys.has(`${m.key}.edit`));

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb">Administration</div>
          <h1>Roles & permissions</h1>
          <p>Choose, module by module, what each role can see (View) and work on (Edit) across the bid flow.</p>
        </div>
        {canEdit && (
          <div className="row">
            <button type="button" className="btn pri" onClick={startNew}><IconPlus className="i" stroke={2} /> New role</button>
          </div>
        )}
      </div>

      {error && <div className="alert bad" role="alert">Error: {error}</div>}
      {notice && <div className="alert good" role="status">{notice}</div>}

      <div className="g g12">
        <div className="card" style={{ alignSelf: 'start' }}>
          <h2>Roles <small>{roles ? roles.length : '…'}</small></h2>
          <ul className="list">
            {(roles ?? []).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className={`role-item ${selected === r.id ? 'on' : ''}`}
                  aria-current={selected === r.id ? 'true' : undefined}
                  onClick={() => { choose(r); setNotice(''); }}
                >
                  <span className="av" style={{ borderRadius: 8 }}>
                    {r.locked ? <IconLock className="i" stroke={1.8} /> : <IconShieldLock className="i" stroke={1.8} />}
                  </span>
                  <span className="grow">
                    <b>{r.name}</b>
                    <span>{r.userCount} {r.userCount === 1 ? 'person' : 'people'} · {r.permissionKeys.includes('tenders.view') ? 'All tenders' : r.permissionKeys.includes('tenders.own_only') ? 'Only their own' : 'Own + their stages'}</span>
                  </span>
                  <span className={`pill ${r.isSystem ? 'p-mute' : 'p-info'}`}>{r.isSystem ? 'Built-in' : 'Custom'}</span>
                </button>
              </li>
            ))}
            {isNew && (
              <li>
                <span className="role-item on">
                  <span className="av" style={{ borderRadius: 8 }}><IconPlus className="i" stroke={2} /></span>
                  <span className="grow"><b>{name || 'New role'}</b><span>Not saved yet</span></span>
                </span>
              </li>
            )}
          </ul>
        </div>

        {(role || isNew) && (
          <div className="card">
            <h2>
              {isNew ? 'New role' : role!.name}
              <small>{role?.locked ? 'Always has full access' : isNew ? 'Pick a name and its access' : `${role!.userCount} ${role!.userCount === 1 ? 'person' : 'people'} in this role`}</small>
            </h2>

            {role?.locked && (
              <div className="alert info" style={{ marginBottom: 14 }}>
                Admin always has every permission, so nobody can be locked out of Users & roles.
              </div>
            )}

            {(isNew || (role && !role.isSystem)) && (
              <div className="form" style={{ marginBottom: 16 }}>
                <div className="field">
                  <label className="req" htmlFor="role-name">Role name</label>
                  <input id="role-name" value={name} disabled={!canEdit} placeholder="e.g. Sales manager" onChange={(e) => setName(e.target.value)} />
                </div>
                {isNew && (
                  <div className="field">
                    <label htmlFor="role-template">Start from</label>
                    <select id="role-template" value={template} onChange={(e) => applyTemplate(e.target.value)}>
                      <option value="">No access</option>
                      {(roles ?? []).map((r) => <option key={r.id} value={r.id}>Copy of {r.name}</option>)}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div className="field" style={{ marginBottom: 16 }}>
              <label>Which tenders can people in this role see?</label>
              <div className="scope" role="radiogroup" aria-label="Which tenders can people in this role see?">
                {SCOPES.map((o) => (
                  <button key={o.value} type="button" role="radio" aria-checked={scope === o.value} disabled={locked}
                    className="scope-opt" onClick={() => setScope(o.value)}>
                    <b>{o.label}</b>
                    <span>{o.help}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="tw" style={{ margin: '0 -20px' }}>
              <table className="perm">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th style={{ width: 110, textAlign: 'center' }}>
                      View
                      {!locked && <button type="button" className="mini" onClick={() => setAll('view', !allView)}>{allView ? 'none' : 'all'}</button>}
                    </th>
                    <th style={{ width: 110, textAlign: 'center' }}>
                      Edit
                      {!locked && <button type="button" className="mini" onClick={() => setAll('edit', !allEdit)}>{allEdit ? 'none' : 'all'}</button>}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {gridModules.map((m) => {
                    const v = keys.has(`${m.key}.view`);
                    const e = keys.has(`${m.key}.edit`);
                    return (
                      <tr key={m.key}>
                        <td style={{ whiteSpace: 'normal' }}>
                          <b style={{ color: 'var(--ink)' }}>{m.label}</b>
                          <span className="perm-help">View: {m.view}{m.edit ? ` · Edit: ${m.edit}` : ''}</span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button type="button" className="tg" role="switch" aria-checked={v} disabled={locked}
                            aria-label={`${m.label}: view`} onClick={() => toggle(m.key, 'view')} />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {m.edit ? (
                            <button type="button" className="tg" role="switch" aria-checked={e} disabled={locked}
                              aria-label={`${m.label}: edit`} onClick={() => toggle(m.key, 'edit')} />
                          ) : <span style={{ color: 'var(--muted)' }}>—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {canEdit && !role?.locked && (
              <div className="row end" style={{ justifyContent: 'space-between' }}>
                <div>
                  {role && !role.isSystem && (
                    <button type="button" className="btn ghost" disabled={busy || role.userCount > 0} onClick={remove}
                      title={role.userCount > 0 ? 'Move its users to another role first' : undefined}>
                      <IconTrash className="i" stroke={1.8} /> Delete role
                    </button>
                  )}
                </div>
                <div className="row">
                  {dirty && !isNew && <span className="hint">Unsaved changes</span>}
                  <button type="button" className="btn pri" disabled={busy || !dirty || name.trim().length < 2} onClick={save}>
                    {busy ? <span className="spin" /> : <IconCheck className="i" stroke={2} />} {isNew ? 'Create role' : 'Save changes'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
