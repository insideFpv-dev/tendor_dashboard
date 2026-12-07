'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthCard } from '@/components/PasswordForm';
import { api } from '@/lib/api';

/** Ask for a one-time reset link by email. The answer is the same whether or not the email has an account. */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ message: string }>('/auth/forgot-password', { body: { email } });
      setSent(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Reset your password" intro="Enter your work email. We’ll send you a link to choose a new password.">
      {sent ? (
        <div className="alert good" role="status">{sent} The link works once and expires in 30 minutes.</div>
      ) : (
        <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
          {error && <div className="alert bad" role="alert">Error: {error}</div>}
          <div className="field">
            <label htmlFor="fe">Email</label>
            <input id="fe" type="email" autoComplete="username" required placeholder="name@insidefpv.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button className="btn pri" type="submit" disabled={busy || !email} style={{ justifyContent: 'center' }}>
            {busy && <span className="spin" />} Send reset link
          </button>
        </form>
      )}
      <Link href="/login">Back to sign in</Link>
    </AuthCard>
  );
}
