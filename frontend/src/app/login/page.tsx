'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';

/** Harbor auth page: accent-coloured panel on the left, sign-in form on the right. */
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // The server sets an httpOnly session cookie; nothing is stored in the browser by this page
      const { mustChangePassword } = await api<{ mustChangePassword: boolean }>('/auth/login', { body: { email, password } });
      window.location.href = mustChangePassword ? '/set-password' : '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="art">
        <div className="brand" style={{ color: 'inherit', padding: 0 }}>
          <span className="mk" style={{ background: 'var(--on-accent)', color: 'var(--accent)' }}>T</span>
          Tender Dashboard
        </div>
        <div>
          <h2>Every tender, from bid to order.</h2>
          <p>Sales and Tech work each stage together, and everyone is notified as the tender moves on.</p>
        </div>
        <small style={{ opacity: 0.85 }}>Inside FPV</small>
      </div>
      <div className="fm">
        <form className="box" onSubmit={submit}>
          <h1 style={{ fontSize: 26 }}>Welcome back</h1>
          <p style={{ color: 'var(--muted)', margin: 0 }}>Sign in to your account.</p>
          {error && <div className="alert bad" role="alert">Error: {error}</div>}
          <div className="field">
            <label htmlFor="le">Email</label>
            <input id="le" type="email" placeholder="name@insidefpv.com" autoComplete="username" required
              value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="lp">Password</label>
            <input id="lp" type="password" placeholder="Your password" autoComplete="current-password" required
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn pri" type="submit" style={{ justifyContent: 'center' }} disabled={busy}>
            {busy && <span className="spin" />} {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <p style={{ color: 'var(--muted)', margin: 0 }}>
            <Link href="/forgot-password">Forgot your password?</Link> · Accounts are created by your admin.
          </p>
        </form>
      </div>
    </div>
  );
}
