'use client';

import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ListHead, ListView } from '@/components/ListView';
import { Dialog, Field, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { nameError, normalisePhone, phoneError } from '@/lib/rules';
import { CONTACT_ROLE, fmtShort, STATE_LABEL, STATE_PILL, STEP_TITLES, type Contact, type TenderState } from '@/lib/types';

interface CustomerRow {
  id: string; unitName: string; organisation: string | null; address: string | null; city: string | null; state: string | null; pincode: string | null;
  contactCount: number; co?: { name: string; phone: string | null } | null; bids: number; open: number; won: number; lost: number; winRate: number | null;
}
interface CustomerDetail extends CustomerRow {
  contacts: Contact[];
  tenders: { id: string; bidNo: string; itemCategory: string | null; quantity: number | null; bidEndDate: string | null; state: TenderState; currentStep: number }[];
}

export default function CustomersPage() {
  return <Suspense><Customers /></Suspense>;
}

function Customers() {
  const { can } = useAuth();
  const params = useSearchParams();
  const { data, error, reload } = useLoad<CustomerRow[]>('/customers');
  const [selected, setSelected] = useState<string | null>(params.get('id'));
  const [adding, setAdding] = useState(false);
  const orgs = [...new Set((data ?? []).map((c) => c.organisation).filter((x): x is string => !!x))].sort();

  return (
    <>
      <ListHead title="Customers">
        {can('customers.edit') && <button type="button" className="btn pri" onClick={() => setAdding(true)}><IconPlus className="i" stroke={2} /> Add Customer</button>}
      </ListHead>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <ListView<CustomerRow>
        rows={data}
        rowKey={(c) => c.id}
        onRow={(c) => setSelected(selected === c.id ? null : c.id)}
        selectedKey={selected}
        sections={[{
          title: 'Organisation',
          items: [{ key: 'all', label: 'All', match: () => true }, ...orgs.map((o) => ({ key: o, label: o, match: (c: CustomerRow) => c.organisation === o }))],
        }]}
        filters={[
          { key: 'name', label: 'Customer', kind: 'text', value: (c) => [c.unitName] },
          { key: 'org', label: 'Organisation', kind: 'select', options: orgs.map((o) => ({ value: o, label: o })), match: (c, v) => c.organisation === v },
          { key: 'city', label: 'City', kind: 'text', value: (c) => [c.city, c.state] },
        ]}
        sort={{ label: 'Customer', value: (c) => c.unitName.toLowerCase() }}
        columns={[
          { key: 'name', label: 'Customer', title: true, render: (c) => c.unitName },
          { key: 'org', label: 'Organisation', render: (c) => c.organisation ?? '—' },
          { key: 'loc', label: 'Location', render: (c) => [c.city, c.state].filter(Boolean).join(', ') || '—' },
          { key: 'co', label: 'Commanding Officer', render: (c) => c.co?.name ?? '—' },
          { key: 'phone', label: 'Phone', render: (c) => (c.co?.phone ? <span className="mono">+91 {c.co.phone}</span> : '—') },
          { key: 'bids', label: 'Bids', num: true, render: (c) => c.bids },
          { key: 'won', label: 'Won', num: true, render: (c) => c.won },
        ]}
        empty={<><h3>No customers yet</h3><div>They are added automatically when a bid is sent to Tech, or you can add one.</div></>}
        onClosePanel={() => setSelected(null)}
        backLabel="Customers"
        panel={selected && <CustomerPanel key={selected} id={selected} canEdit={can('customers.edit')} onChanged={reload} onDeleted={() => { setSelected(null); reload(); }} />}
      />

      {adding && <CustomerDialog onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setSelected(id); reload(); }} />}
    </>
  );
}

function CustomerPanel({ id, canEdit, onChanged, onDeleted }: { id: string; canEdit: boolean; onChanged: () => void; onDeleted: () => void }) {
  const { data: c, error, reload } = useLoad<CustomerDetail>(`/customers/${id}`);
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState<Contact | 'new' | null>(null);
  const [err, setErr] = useState('');
  const changed = () => { reload(); onChanged(); };
  if (error) return <div className="card"><div className="alert bad">{error}</div></div>;
  if (!c) return <div className="card"><span className="spin" /></div>;

  async function removeContact(x: Contact) {
    if (!window.confirm(`Remove ${x.name}?`)) return;
    await api(`/customers/${id}/contacts/${x.id}`, { method: 'DELETE' }).then(changed).catch((e) => setErr((e as Error).message));
  }
  async function removeCustomer() {
    if (!window.confirm(`Delete ${c!.unitName}?`)) return;
    await api(`/customers/${id}`, { method: 'DELETE' }).then(onDeleted).catch((e) => setErr((e as Error).message));
  }

  return (
    <div className="card">
      <h2>{c.unitName}<small className="accent">{c.bids} bid{c.bids === 1 ? '' : 's'}</small></h2>
      <dl className="facts">
        <div><dt>Organisation</dt><dd>{c.organisation ?? '—'}</dd></div>
        <div><dt>City · state</dt><dd>{[c.city, c.state].filter(Boolean).join(', ') || '—'}</dd></div>
        <div><dt>Pin code</dt><dd>{c.pincode ?? '—'}</dd></div>
        <div><dt>Won · lost</dt><dd>{c.won} · {c.lost}{c.winRate != null ? ` (${c.winRate}% won)` : ''}</dd></div>
        <div style={{ gridColumn: '1 / -1' }}><dt>Address</dt><dd>{c.address ?? '—'}</dd></div>
      </dl>
      {canEdit && (
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="btn sm" onClick={() => setEditing(true)}><IconPencil className="i" stroke={1.8} /> Edit</button>
          {c.bids === 0 && <button type="button" className="btn ghost sm" onClick={removeCustomer}><IconTrash className="i" stroke={1.8} /> Delete</button>}
        </div>
      )}

      <h3 className="sub" style={{ marginTop: 18 }}>Contacts</h3>
      <ul className="list">
        {!c.contacts.length && <li className="muted">No contacts yet</li>}
        {c.contacts.map((x) => (
          <li key={x.id}>
            <div className="grow"><b>{x.name}</b><span>{CONTACT_ROLE[x.role]}{x.email ? ` · ${x.email}` : ''}</span></div>
            <span className="mono">{x.phone ? `+91 ${x.phone}` : ''}</span>
            {canEdit && <>
              <button type="button" className="btn ghost sm" aria-label={`Edit ${x.name}`} onClick={() => setContact(x)}><IconPencil className="i" stroke={1.8} /></button>
              <button type="button" className="btn ghost sm" aria-label={`Remove ${x.name}`} onClick={() => removeContact(x)}><IconTrash className="i" stroke={1.8} /></button>
            </>}
          </li>
        ))}
      </ul>
      {canEdit && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setContact('new')}><IconPlus className="i" stroke={2} /> Add contact</button>}
      <p className="hint">Phone numbers are 10-digit mobiles.</p>
      {err && <div className="alert bad">{err}</div>}

      {c.tenders.length > 0 && (
        <>
          <h3 className="sub" style={{ marginTop: 18 }}>Bids</h3>
          <ul className="list">
            {c.tenders.map((t) => (
              <li key={t.id}>
                <div className="grow"><Link href={`/tenders/${t.id}`}><b className="mono">{t.bidNo}</b></Link><span>{t.itemCategory} × {t.quantity ?? '—'} · closes {fmtShort(t.bidEndDate, false)}</span></div>
                <span className={STATE_PILL[t.state]}>{t.state === 'OPEN' ? STEP_TITLES[t.currentStep] : STATE_LABEL[t.state]}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && <CustomerDialog customer={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); changed(); }} />}
      {contact && <ContactDialog customerId={id} contact={contact === 'new' ? null : contact} onClose={() => setContact(null)} onSaved={() => { setContact(null); changed(); }} />}
    </div>
  );
}

function CustomerDialog({ customer, onClose, onSaved }: { customer?: CustomerRow; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({
    unitName: customer?.unitName ?? '', organisation: customer?.organisation ?? '', address: customer?.address ?? '',
    city: customer?.city ?? '', state: customer?.state ?? '', pincode: customer?.pincode ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pinErr = f.pincode && !/^\d{6}$/.test(f.pincode) ? 'Pin code is 6 digits' : '';
  async function save() {
    setBusy(true);
    setError('');
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || undefined]));
    try {
      const res = await api<{ id: string }>(customer ? `/customers/${customer.id}` : '/customers', { method: customer ? 'PATCH' : 'POST', body });
      onSaved(res.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <Dialog title={customer ? 'Edit customer' : 'Add customer'} onClose={onClose}>
      <div className="form">
        <Field label="Unit / office" required full value={f.unitName} onChange={set('unitName')} maxLength={200} placeholder="e.g. 3 NAGA Regt" />
        <Field label="Organisation" value={f.organisation} onChange={set('organisation')} maxLength={200} placeholder="e.g. Indian Army" />
        <Field label="City" value={f.city} onChange={set('city')} maxLength={80} />
        <Field label="Address" full value={f.address} onChange={set('address')} maxLength={500} />
        <Field label="State" value={f.state} onChange={set('state')} maxLength={80} />
        <Field label="Pin code" value={f.pincode} onChange={set('pincode')} inputMode="numeric" maxLength={6} error={pinErr} />
      </div>
      {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || f.unitName.trim().length < 2 || !!pinErr} onClick={save}>{busy && <span className="spin" />} Save</button>
      </div>
    </Dialog>
  );
}

function ContactDialog({ customerId, contact, onClose, onSaved }: { customerId: string; contact: Contact | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ role: contact?.role ?? 'CO', name: contact?.name ?? '', phone: contact?.phone ?? '', email: contact?.email ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    const body = { role: f.role, name: f.name.trim(), phone: f.phone.trim() ? normalisePhone(f.phone) : undefined, email: f.email.trim() || undefined };
    try {
      await api(contact ? `/customers/${customerId}/contacts/${contact.id}` : `/customers/${customerId}/contacts`, { method: contact ? 'PATCH' : 'POST', body });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={contact ? 'Edit contact' : 'Add contact'} onClose={onClose}>
      <div className="form">
        <div className="field">
          <label className="req" htmlFor="c-role">Role</label>
          <select id="c-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Contact['role'] })}>
            {Object.entries(CONTACT_ROLE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <Field label="Name" required value={f.name} onChange={(v) => setF({ ...f, name: v })} error={nameError(f.name)} maxLength={80} />
        <Field label="Mobile" type="tel" inputMode="tel" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} error={phoneError(f.phone)} placeholder="98765 43210" maxLength={16} />
        <Field label="Email" type="email" value={f.email} onChange={(v) => setF({ ...f, email: v })} maxLength={120} />
      </div>
      {error && <div className="alert bad" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || !f.name.trim() || !!nameError(f.name) || !!phoneError(f.phone)} onClick={save}>{busy && <span className="spin" />} Save</button>
      </div>
    </Dialog>
  );
}
