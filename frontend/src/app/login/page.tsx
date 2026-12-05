'use client';

import { useState } from 'react';
import { api } from '@/lib/api';

/** Tabler sign-in page. */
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
      const { accessToken } = await api<{ accessToken: string }>('/auth/login', { body: { email, password } });
      localStorage.setItem('token', accessToken);
      window.location.href = '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="page page-center">
      <div className="container container-tight py-4">
        <div className="text-center mb-4">
          <span className="navbar-brand fs-2 fw-bold">
            Tender <span className="text-primary">Dashboard</span>
          </span>
          <div className="text-secondary">Inside FPV</div>
        </div>
        <div className="card card-md">
          <div className="card-status-top bg-primary" />
          <form className="card-body" onSubmit={submit} autoComplete="on">
            <h2 className="h2 text-center mb-4">Sign in to your account</h2>
            {error && <div className="alert alert-danger" role="alert">Error: {error}</div>}
            <div className="mb-3">
              <label className="form-label" htmlFor="email">Email address</label>
              <input id="email" type="email" className="form-control" autoComplete="username"
                value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="mb-2">
              <label className="form-label" htmlFor="password">Password</label>
              <input id="password" type="password" className="form-control" autoComplete="current-password"
                value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <div className="form-footer">
              <button type="submit" className="btn btn-primary w-100" disabled={busy}>
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </div>
          </form>
        </div>
        <div className="text-center text-secondary mt-3">Accounts are created by your admin.</div>
      </div>
    </div>
  );
}
