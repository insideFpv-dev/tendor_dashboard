'use client';

import { useState } from 'react';
import { api } from '@/lib/api';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const { accessToken } = await api<{ accessToken: string }>('/auth/login', { body: { email, password } });
      localStorage.setItem('token', accessToken);
      window.location.href = '/';
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form onSubmit={submit} className="card mx-auto mt-24 max-w-sm space-y-4">
      <h1 className="text-2xl font-bold">Sign in</h1>
      <div>
        <label className="label">Email</label>
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div>
        <label className="label">Password</label>
        <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      {error && <p className="text-sm font-semibold text-brand-text">Error: {error}</p>}
      <button className="btn w-full">Sign in</button>
    </form>
  );
}
