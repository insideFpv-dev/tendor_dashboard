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
  // Two-step login (Admin, Accounts, HR): the server emails a 6-digit code
  const [step2, setStep2] = useState<{ ticket: string; sentTo: string } | null>(null);
  const [code, setCode] = useState('');

  type LoginAnswer = { mustChangePassword?: boolean; twoFactor?: boolean; ticket?: string; sentTo?: string };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // The server sets an httpOnly session cookie; nothing is stored in the browser by this page
      const r = step2
        ? await api<LoginAnswer>('/auth/login/verify', { body: { ticket: step2.ticket, code: code.trim() } })
        : await api<LoginAnswer>('/auth/login', { body: { email, password } });
      if (r.twoFactor && r.ticket) {
        setStep2({ ticket: r.ticket, sentTo: r.sentTo ?? 'your email' });
        setBusy(false);
        return;
      }
      window.location.href = r.mustChangePassword ? '/set-password' : '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="art">
        {/* No logo or name on the red panel: the full logo is on the right */}
        <span />
        <div>
          <h2>Every bid, from GeM to payment.</h2>
          <p>Sales, Tech and Accounts work each step together, and everyone knows what’s next.</p>
        </div>
        <small style={{ opacity: 0.7 }}>insideFPV</small>
      </div>
      <div className="fm">
        <form className="box" onSubmit={submit}>
          <img className="auth-logo" src="/brand/insidefpv-logo.png" alt="insideFPV" width={180} height={53} />
          <h1 style={{ fontSize: 26 }}>{step2 ? 'Enter your code' : 'Welcome back'}</h1>
          <p style={{ color: 'var(--muted)', margin: 0 }}>{step2 ? `We emailed a 6-digit code to ${step2.sentTo}. It expires in 10 minutes.` : 'Sign in to your account.'}</p>
          {error && <div className="alert bad" role="alert">Error: {error}</div>}
          {step2 ? (
            <div className="field">
              <label htmlFor="lc">Sign-in code</label>
              <input id="lc" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus
                placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ letterSpacing: 4, fontSize: 18 }} />
            </div>
          ) : <>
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
          </>}
          <button className="btn pri" type="submit" style={{ justifyContent: 'center' }} disabled={busy || (!!step2 && code.length !== 6)}>
            {busy && <span className="spin" />} {busy ? 'Signing in…' : step2 ? 'Verify and sign in' : 'Sign in'}
          </button>
          {step2 && <button type="button" className="btn ghost" onClick={() => { setStep2(null); setCode(''); setError(''); }}>Back</button>}
          <p style={{ color: 'var(--muted)', margin: 0 }}>
            <Link href="/forgot-password">Forgot your password?</Link> · Accounts are created by your admin.
          </p>
        </form>
      </div>
    </div>
  );
}
