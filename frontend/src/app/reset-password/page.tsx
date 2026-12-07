'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthCard, NewPasswordFields, passwordReady } from '@/components/PasswordForm';
import { api } from '@/lib/api';

/** Opened from the emailed link: /reset-password?token=… */
export default function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const [next, setNext] = useState({ pw: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  // Read the token from the address once, then drop it from the address bar and history
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('token') ?? '';
    setToken(t);
    if (t) window.history.replaceState(null, '', '/reset-password');
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/reset-password', { body: { token, newPassword: next.pw } });
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Choose a new password">
      {done ? (
        <>
          <div className="alert good" role="status">Your password has been changed. Sign in with the new one.</div>
          <Link className="btn pri" href="/login" style={{ justifyContent: 'center' }}>Sign in</Link>
        </>
      ) : !token ? (
        <>
          <div className="alert bad" role="alert">This page needs the link from the reset email.</div>
          <Link href="/forgot-password">Ask for a new link</Link>
        </>
      ) : (
        <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
          {error && <div className="alert bad" role="alert">Error: {error} <Link href="/forgot-password">Ask for a new link</Link></div>}
          <NewPasswordFields value={next} onChange={setNext} />
          <button className="btn pri" type="submit" disabled={busy || !passwordReady(next)} style={{ justifyContent: 'center' }}>
            {busy && <span className="spin" />} Save new password
          </button>
        </form>
      )}
    </AuthCard>
  );
}
