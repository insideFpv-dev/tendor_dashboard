'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { api, PUBLIC_PATHS } from './api';
import type { AuthUser } from './types';

const AuthContext = createContext<{ user: AuthUser | null; can: (p: string) => boolean }>({
  user: null,
  can: () => false,
});

/**
 * Asks the API who is signed in (the session is an httpOnly cookie the page can't read).
 * Not signed in → /login. Must still choose their own password → /set-password.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (PUBLIC_PATHS.includes(path)) return;
    api<AuthUser>('/auth/me')
      .then((u) => {
        setUser(u);
        if (u.mustChangePassword && path !== '/set-password') router.replace('/set-password');
      })
      .catch(() => router.replace('/login'));
  }, [path, router]);

  const can = (p: string) => !!user?.permissions.includes(p);
  return <AuthContext.Provider value={{ user, can }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
