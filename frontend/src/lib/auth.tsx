'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken } from './api';
import type { AuthUser } from './types';

const AuthContext = createContext<{ user: AuthUser | null; can: (p: string) => boolean }>({
  user: null,
  can: () => false,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (path === '/login') return;
    if (!getToken()) {
      router.replace('/login');
      return;
    }
    api<AuthUser>('/auth/me').then(setUser).catch(() => router.replace('/login'));
  }, [path, router]);

  const can = (p: string) => !!user?.permissions.includes(p);
  return <AuthContext.Provider value={{ user, can }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
