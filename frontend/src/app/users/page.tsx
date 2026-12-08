'use client';

import { IconCheck, IconUserPlus, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { Dialog, Footer } from '@/components/ui';
import { api } from '@/lib/api';
import { fromIstInput, toIstInput } from '@/lib/ist';
import { useAuth } from '@/lib/auth';
import { fmtDate, initials, type Employee } from '@/lib/types';

interface Role { id: string; name: string }

const EMPTY = { name: '', email: '', phone: '', password: '', roleId: '' };

/** Admin only: list users, add a user, change role, activate / deactivate. */
export default function UsersPage() {
  const { user, can } = useAuth();
  const [users, setUsers] = useState<Employee[] | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [access, setAccess] = useState<Employee | null>(null);

  const load = useCallback(() => {
    api<Employee[]>('/employees').then(setUsers).catch((e) => setError((e as Error).message));
    api<Role[]>('/roles').then((r) => setRoles(r.map(({ id, name }) => ({ id, name })))).catch(() => {});
  }, []);

  useEffect(() => {
    if (can('users.view')) load();
  }, [can, load]);

  if (user && !can('users.view')) {
    return <div className="alert warn" role="alert">You don’t have access to Users & roles.</div>;
  }

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/users', { body: { ...form, phone: form.phone || undefined } });
      setNotice(`${form.name} was added. They can now sign in with ${form.email}.`);
      setForm(EMPTY);
      setShowForm(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function update(u: Employee, body: { roleId?: string; isActive?: boolean }, done: string) {
    setError('');
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body });
      setNotice(done);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  /** Email a one-time link (if email is set up), or set a temporary password they must change. */
  async function resetPassword(u: Employee) {
    setError('');
    try {
      const r = await api<{ sent: boolean }>(`/users/${u.id}/send-reset`, { method: 'POST' });
      if (r.sent) return setNotice(`A password reset link was emailed to ${u.name}.`);
      const temp = window.prompt(
        `Email isn't set up yet, so no link could be sent.\n\nType a temporary password for ${u.name} (at least 8 characters). Give it to them in person; they'll choose their own at sign-in.`,
      );
      if (!temp) return;
      await api(`/users/${u.id}/temp-password`, { body: { password: temp } });
      setNotice(`${u.name} has a temporary password and must choose their own at next sign-in.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const canEdit = can('users.edit');
  const list = users ?? [];
  const activeCount = list.filter((u) => u.isActive !== false).length;

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb">Administration</div>
          <h1>Users</h1>
          <p>{users ? `${activeCount} active of ${list.length}. Add people and choose what they can do.` : 'Loading…'}</p>
        </div>
        {canEdit && <div className="row">
          <button type="button" className={showForm ? 'btn' : 'btn pri'} onClick={() => { setShowForm(!showForm); setNotice(''); }}>
            {showForm ? <IconX className="i" stroke={2} /> : <IconUserPlus className="i" stroke={1.8} />}
            {showForm ? 'Cancel' : 'Add user'}
          </button>
        </div>}
      </div>

      {error && <div className="alert bad" role="alert">Error: {error}</div>}
      {notice && <div className="alert good" role="status"><IconCheck className="i" stroke={2} style={{ verticalAlign: -4, marginRight: 6 }} />{notice}</div>}

      {showForm && (
        <form className="card" onSubmit={addUser}>
          <h2>Add User</h2>
          <div className="form">
            <div className="field">
              <label className="req" htmlFor="u-name">Full name</label>
              <input id="u-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="field">
              <label className="req" htmlFor="u-email">Email</label>
              <input id="u-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="u-phone">Phone</label>
              <input id="u-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="field">
              <label className="req" htmlFor="u-role">Role</label>
              <select id="u-role" required value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
                <option value="">Select a role…</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="req" htmlFor="u-password">Temporary password</label>
              <input id="u-password" type="password" required minLength={8} autoComplete="new-password"
                value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <span className="hint">They choose their own password the first time they sign in.</span>
              <span className="hint">At least 8 characters. Share it with the person securely.</span>
            </div>
          </div>
          <div className="row end">
            <button type="submit" className="btn pri" disabled={busy}>
              {busy ? <span className="spin" /> : <IconUserPlus className="i" stroke={1.8} />} Add user
            </button>
          </div>
        </form>
      )}

      <div className="card">
        <h2>Everyone <small>{list.length} people</small></h2>
        <div className="tw">
          <table>
            <thead>
              <tr><th>Name</th><th>Phone</th><th>Role</th><th>Also</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {!users && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>Loading users…</td></tr>}
              {list.map((u) => {
                const me = u.id === user?.id;
                const active = u.isActive !== false;
                return (
                  <tr key={u.id} style={active ? undefined : { color: 'var(--muted)' }}>
                    <td>
                      <div className="who">
                        <span className="av">{initials(u.name)}</span>
                        <div>
                          <b style={{ color: 'var(--ink)' }}>{u.name}</b>
                          {me && <span className="pill p-mute" style={{ marginLeft: 8 }}>You</span>}
                          <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="mono">{u.phone || '—'}</td>
                    <td>
                      {me || !canEdit ? (
                        <span className="pill p-info">{u.role.name}</span>
                      ) : (
                        <select
                          aria-label={`Role for ${u.name}`}
                          value={u.role.id ?? ''}
                          onChange={(e) => {
                            const r = roles.find((x) => x.id === e.target.value);
                            update(u, { roleId: e.target.value }, `${u.name} is now ${r?.name ?? 'updated'}.`);
                          }}
                        >
                          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      {u.extraRoles?.length ? u.extraRoles.map((r) => r.name).join(', ') : <span className="muted">—</span>}
                      {!me && canEdit && <button type="button" className="btn ghost sm" style={{ marginLeft: 6 }} onClick={() => setAccess(u)}>Roles &amp; access</button>}
                    </td>
                    <td>
                      <span className={`pill ${active ? 'p-good' : 'p-mute'}`}>{active ? 'Active' : 'Inactive'}</span>
                      {u.accessUntil && <div className="hint" style={{ color: new Date(u.accessUntil) < new Date() ? 'var(--bad)' : undefined }}>until {fmtDate(u.accessUntil)}</div>}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {!me && canEdit && active && (
                        <button type="button" className="btn ghost sm" style={{ marginRight: 6 }} onClick={() => resetPassword(u)}>
                          Reset password
                        </button>
                      )}
                      {!me && canEdit && (
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => update(u, { isActive: !active }, `${u.name} was ${active ? 'deactivated and can no longer sign in' : 'activated'}.`)}
                        >
                          {active ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {access && <AccessDialog u={access} roles={roles} onClose={() => setAccess(null)} onSaved={(msg) => { setAccess(null); setNotice(msg); load(); }} />}
    </>
  );
}

/** Extra roles (widest permission applies) and temporary access with an end date (e.g. Auditor). */
function AccessDialog({ u, roles, onClose, onSaved }: { u: Employee; roles: Role[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const [extra, setExtra] = useState<string[]>((u.extraRoles ?? []).map((r) => r.id));
  const [until, setUntil] = useState(toIstInput(u.accessUntil ?? null, 'date'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body: { extraRoleIds: extra, accessUntil: until ? fromIstInput(until) : null } });
      onSaved(`${u.name}'s roles and access were updated.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={`Roles and Access · ${u.name}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>Main role: <b>{u.role.name}</b>. Extra roles add to it: the widest permission of all roles applies.</p>
      <ul className="list">
        {roles.filter((r) => r.id !== u.role.id).map((r) => (
          <li key={r.id}>
            <input type="checkbox" aria-label={r.name} checked={extra.includes(r.id)} onChange={(e) => setExtra(e.target.checked ? [...extra, r.id] : extra.filter((x) => x !== r.id))} />
            <div className="grow"><b>{r.name}</b></div>
          </li>
        ))}
      </ul>
      <div className="form" style={{ marginTop: 12 }}>
        <div className="field">
          <label htmlFor="acc-until">Access until</label>
          <input id="acc-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          <span className="hint">Temporary access (e.g. an auditor): sign-in stops after this date. Leave empty for no end date.</span>
        </div>
      </div>
      <Footer error={error} busy={busy} label="Save" onClick={save}>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </Footer>
    </Dialog>
  );
}
