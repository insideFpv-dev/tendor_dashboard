'use client';

import { IconCheck, IconUserPlus, IconUsers, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { initials, type Employee } from '@/lib/types';

interface Role { id: string; name: string }

const EMPTY = { name: '', email: '', phone: '', password: '', roleId: '' };
const ROLE_BADGE: Record<string, string> = { Admin: 'bg-dark text-white', Sales: 'bg-blue-lt', Tech: 'bg-orange-lt' };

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

  const load = useCallback(() => {
    api<Employee[]>('/employees').then(setUsers).catch((e) => setError((e as Error).message));
    api<Role[]>('/roles').then((r) => setRoles(r.map(({ id, name }) => ({ id, name })))).catch(() => {});
  }, []);

  useEffect(() => {
    if (can('users.manage')) load();
  }, [can, load]);

  if (user && !can('users.manage')) {
    return (
      <div className="page-body"><div className="container-xl">
        <div className="alert alert-warning" role="alert">Only Admin can manage users.</div>
      </div></div>
    );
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

  const list = users ?? [];
  const activeCount = list.filter((u) => u.isActive !== false).length;

  return (
    <>
      <div className="page-header d-print-none">
        <div className="container-xl">
          <div className="row g-2 align-items-center">
            <div className="col">
              <div className="page-pretitle">Administration</div>
              <h2 className="page-title">Users</h2>
              <div className="text-secondary mt-1">{users ? `${activeCount} active of ${list.length}` : 'Loading…'}</div>
            </div>
            <div className="col-auto ms-auto">
              <button type="button" className="btn btn-primary" onClick={() => { setShowForm(!showForm); setNotice(''); }}>
                {showForm ? <IconX size={20} className="me-2" /> : <IconUserPlus size={20} className="me-2" />}
                {showForm ? 'Cancel' : 'Add user'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="page-body">
        <div className="container-xl">
          <div className="row row-cards">
            {error && <div className="col-12"><div className="alert alert-danger mb-0" role="alert">Error: {error}</div></div>}
            {notice && (
              <div className="col-12">
                <div className="alert alert-success mb-0 d-flex align-items-center" role="status">
                  <IconCheck size={20} className="me-2" /> {notice}
                </div>
              </div>
            )}

            {showForm && (
              <div className="col-12">
                <form className="card" onSubmit={addUser}>
                  <div className="card-status-top bg-primary" />
                  <div className="card-header"><h3 className="card-title">Add user</h3></div>
                  <div className="card-body">
                    <div className="row g-3">
                      <div className="col-md-6 col-lg-4">
                        <label className="form-label required" htmlFor="u-name">Full name</label>
                        <input id="u-name" className="form-control" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                      </div>
                      <div className="col-md-6 col-lg-4">
                        <label className="form-label required" htmlFor="u-email">Email</label>
                        <input id="u-email" type="email" className="form-control" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                      </div>
                      <div className="col-md-6 col-lg-4">
                        <label className="form-label" htmlFor="u-phone">Phone</label>
                        <input id="u-phone" type="tel" className="form-control" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                      </div>
                      <div className="col-md-6 col-lg-4">
                        <label className="form-label required" htmlFor="u-password">Password</label>
                        <input id="u-password" type="password" className="form-control" required minLength={8} autoComplete="new-password"
                          value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                        <small className="form-hint">At least 8 characters. Share it with the person securely.</small>
                      </div>
                      <div className="col-md-6 col-lg-4">
                        <label className="form-label required" htmlFor="u-role">Role</label>
                        <select id="u-role" className="form-select" required value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
                          <option value="">Select a role…</option>
                          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                  <div className="card-footer text-end">
                    <button type="submit" className="btn btn-primary" disabled={busy}>
                      {busy ? <span className="spinner-border spinner-border-sm me-2" /> : <IconUserPlus size={18} className="me-2" />}
                      Add user
                    </button>
                  </div>
                </form>
              </div>
            )}

            <div className="col-12">
              <div className="card">
                <div className="card-header"><h3 className="card-title"><IconUsers size={20} className="me-2" />Everyone</h3></div>
                <div className="table-responsive">
                  <table className="table card-table table-vcenter">
                    <thead>
                      <tr><th>Name</th><th>Phone</th><th>Role</th><th>Status</th><th className="w-1" /></tr>
                    </thead>
                    <tbody>
                      {!users && <tr><td colSpan={5} className="text-secondary">Loading users…</td></tr>}
                      {list.map((u) => {
                        const me = u.id === user?.id;
                        const active = u.isActive !== false;
                        return (
                          <tr key={u.id} className={active ? '' : 'text-secondary'}>
                            <td>
                              <div className="d-flex align-items-center">
                                <span className={`avatar avatar-sm me-2 ${active ? 'bg-primary-lt' : 'bg-secondary-lt'}`}>{initials(u.name)}</span>
                                <div>
                                  <div className="fw-bold">{u.name}{me && <span className="badge bg-secondary-lt ms-2">You</span>}</div>
                                  <div className="text-secondary small">{u.email}</div>
                                </div>
                              </div>
                            </td>
                            <td>{u.phone || '—'}</td>
                            <td style={{ minWidth: 160 }}>
                              {me ? (
                                <span className={`badge ${ROLE_BADGE[u.role.name] ?? 'bg-secondary-lt'}`}>{u.role.name}</span>
                              ) : (
                                <select
                                  className="form-select form-select-sm"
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
                              <span className={`badge ${active ? 'bg-green-lt' : 'bg-secondary-lt'}`}>{active ? 'Active' : 'Inactive'}</span>
                            </td>
                            <td>
                              {!me && (
                                <button
                                  type="button"
                                  className={`btn btn-sm ${active ? 'btn-outline-secondary' : 'btn-outline-primary'}`}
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
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
