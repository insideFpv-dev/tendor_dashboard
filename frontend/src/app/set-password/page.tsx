'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthCard, NewPasswordFields, passwordReady } from '@/components/PasswordForm';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/**
 * Change password. A user an admin created (or reset) lands here first and must choose
 * their own password before using the app (audit A11).
 */
export default function SetPasswordPage() {
  const { user } = useAuth();
  const forced = !!user?.mustChangePassword;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState({ pw: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/change-password', { body: { currentPassword: current, newPassword: next.pw } });
      setDone(true);
      setTimeout(() => (window.location.href = '/'), 1200);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title={forced ? 'Choose your own password' : 'Change password'}
      intro={forced ? 'Your account was set up with a temporary password. Choose your own to continue.' : 'Other devices will be signed out.'}
    >
      {done ? (
        <div className="alert good" role="status">Password changed. Opening the dashboard…</div>
      ) : (
        <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
          {error && <div className="alert bad" role="alert">Error: {error}</div>}
          <div className="field">
            <label htmlFor="cp">{forced ? 'Temporary password' : 'Current password'}</label>
            <input id="cp" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <NewPasswordFields value={next} onChange={setNext} />
          <button className="btn pri" type="submit" disabled={busy || !current || !passwordReady(next)} style={{ justifyContent: 'center' }}>
            {busy && <span className="spin" />} Save password
          </button>
          {!forced && <Link href="/">Cancel</Link>}
        </form>
      )}
    </AuthCard>
  );
}
