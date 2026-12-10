'use client';

import { IconArrowRight, IconEye, IconEyeOff, IconLock, IconMail, IconShieldLock } from '@tabler/icons-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';

/** Sign-in: the drone hero on the left, the sign-in card on the light side (Tender Dashboard login design). */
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

  const [show, setShow] = useState(false);
  return (
    <div className="auth2">
      {/* Drone hero with the headline (Every Tender, From GeM to Payment); the form sits on the light side */}
      <div className="auth2-hero" role="img" aria-label="insideFPV · Every tender, from GeM to payment" />
      <div className="auth2-side">
        <form className="auth2-card" onSubmit={submit}>
          <img className="auth2-logo" src="/brand/insidefpv-logo.png" alt="insideFPV" width={150} height={44} />
          <h1>{step2 ? 'Enter your code' : 'Tender Dashboard'}</h1>
          <p className="auth2-sub">{step2 ? `We emailed a 6-digit code to ${step2.sentTo}. It expires in 10 minutes.` : 'Sign in to your InsideFPV account.'}</p>
          {error && <div className="alert bad" role="alert">{error}</div>}
          {step2 ? (
            <div className="auth2-f">
              <label htmlFor="lc">Sign-in code</label>
              <div className="auth2-in">
                <IconShieldLock className="i" stroke={1.6} />
                <input id="lc" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus
                  placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ letterSpacing: 4 }} />
              </div>
            </div>
          ) : <>
            <div className="auth2-f">
              <label htmlFor="le">Email</label>
              <div className="auth2-in">
                <IconMail className="i" stroke={1.6} />
                <input id="le" type="email" placeholder="name@insidefpv.com" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>
            <div className="auth2-f">
              <label htmlFor="lp">Password</label>
              <div className="auth2-in">
                <IconLock className="i" stroke={1.6} />
                <input id="lp" type={show ? 'text' : 'password'} placeholder="Your password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="auth2-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>
                  {show ? <IconEye className="i" stroke={1.6} /> : <IconEyeOff className="i" stroke={1.6} />}
                </button>
              </div>
            </div>
          </>}
          <button className="auth2-go" type="submit" disabled={busy || (!!step2 && code.length !== 6)}>
            {busy ? <><span className="spin" /> Signing in…</> : <>{step2 ? 'Verify and sign in' : 'Sign in'} <IconArrowRight className="i" stroke={2} /></>}
          </button>
          {step2
            ? <button type="button" className="auth2-link" onClick={() => { setStep2(null); setCode(''); setError(''); }}>Back</button>
            : <Link className="auth2-link" href="/forgot-password">Forgot your password?</Link>}
          <p className="auth2-note">Accounts are created by your admin.</p>
        </form>
      </div>
    </div>
  );
}
