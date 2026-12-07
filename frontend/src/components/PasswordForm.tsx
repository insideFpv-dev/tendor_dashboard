'use client';

import { useState } from 'react';

/** Same rule as the API (backend/src/auth/auth-rules.ts): '' if fine. */
export function passwordProblem(pw: string): string {
  if (!pw) return '';
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (!/\p{L}/u.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.';
  return '';
}

/** New password + confirm, with the rule shown as you type. */
export function NewPasswordFields({ value, onChange }: { value: { pw: string; again: string }; onChange: (v: { pw: string; again: string }) => void }) {
  const [show, setShow] = useState(false);
  const problem = passwordProblem(value.pw);
  const mismatch = value.again && value.again !== value.pw ? 'The two passwords don’t match.' : '';
  return (
    <>
      <div className={`field ${problem ? 'bad' : ''}`}>
        <label htmlFor="np">New password</label>
        <input id="np" type={show ? 'text' : 'password'} autoComplete="new-password" value={value.pw}
          onChange={(e) => onChange({ ...value, pw: e.target.value })} aria-invalid={problem ? true : undefined} />
        {problem ? <span className="err">{problem}</span> : <span className="hint">At least 10 characters, with letters and numbers.</span>}
      </div>
      <div className={`field ${mismatch ? 'bad' : ''}`}>
        <label htmlFor="np2">Type it again</label>
        <input id="np2" type={show ? 'text' : 'password'} autoComplete="new-password" value={value.again}
          onChange={(e) => onChange({ ...value, again: e.target.value })} aria-invalid={mismatch ? true : undefined} />
        {mismatch && <span className="err">{mismatch}</span>}
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
      </label>
    </>
  );
}

export const passwordReady = (v: { pw: string; again: string }) => !!v.pw && !passwordProblem(v.pw) && v.pw === v.again;

/** Centered card used by the password pages. */
export function AuthCard({ title, intro, children }: { title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="auth single">
      <div className="fm">
        <div className="box">
          <img className="auth-logo" src="/brand/insidefpv-logo.png" alt="insideFPV" width={180} height={53} />
          <h1 style={{ fontSize: 24 }}>{title}</h1>
          {intro && <p style={{ color: 'var(--muted)', margin: 0 }}>{intro}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}
