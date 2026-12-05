'use client';

import { IconChevronDown, IconFilePlus, IconHome, IconLogout } from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { initials } from '@/lib/types';
import { NotificationBell } from './NotificationBell';

/** Tabler "condensed" layout: black top bar + white menu bar + page wrapper. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, can } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  if (path === '/login') return <>{children}</>;

  function logout() {
    localStorage.removeItem('token');
    window.location.href = '/login';
  }

  const nav = [
    { href: '/', label: 'Dashboard', icon: <IconHome size={20} stroke={1.75} />, show: true },
    { href: '/tenders/new', label: 'New tender', icon: <IconFilePlus size={20} stroke={1.75} />, show: can('tender.create') },
  ];

  return (
    <div className="page">
      <header className="navbar navbar-expand-md d-print-none tender-navbar" data-bs-theme="dark">
        <div className="container-xl">
          <Link href="/" className="navbar-brand pe-0 pe-md-3 text-decoration-none">
            Tender <span>Dashboard</span>
          </Link>
          <div className="navbar-nav flex-row order-md-last align-items-center gap-3">
            <NotificationBell />
            <div className="nav-item position-relative">
              <button
                type="button"
                className="nav-link d-flex lh-1 p-0 px-2 border-0 bg-transparent"
                onClick={() => setMenuOpen(!menuOpen)}
                aria-expanded={menuOpen}
                aria-label="Account menu"
              >
                <span className="avatar avatar-sm bg-primary text-primary-fg">{user ? initials(user.name) : ''}</span>
                <div className="d-none d-xl-block ps-2 text-start">
                  <div className="text-white">{user?.name ?? ''}</div>
                  <div className="mt-1 small text-secondary">{user?.role ?? ''}</div>
                </div>
                <IconChevronDown size={16} className="ms-1 text-secondary align-self-center" />
              </button>
              {menuOpen && (
                <div className="dropdown-menu dropdown-menu-end dropdown-menu-arrow show user-menu" data-bs-theme="light">
                  <span className="dropdown-header">Signed in as {user?.role}</span>
                  <button type="button" className="dropdown-item" onClick={logout}>
                    <IconLogout size={18} className="me-2" /> Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <header className="navbar-expand-md">
        <div className="navbar">
          <div className="container-xl">
            <ul className="navbar-nav flex-row">
              {nav.filter((n) => n.show).map((n) => {
                const active = n.href === '/' ? path === '/' : path.startsWith(n.href);
                return (
                  <li key={n.href} className={`nav-item ${active ? 'active' : ''}`}>
                    <Link className="nav-link" href={n.href}>
                      <span className="nav-link-icon d-md-none d-lg-inline-block">{n.icon}</span>
                      <span className="nav-link-title">{n.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </header>

      <div className="page-wrapper">{children}</div>
    </div>
  );
}
