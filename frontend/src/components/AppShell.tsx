'use client';

import {
  IconChevronDown, IconFilePlus, IconLayoutDashboard, IconLogout, IconMenu2, IconUsers, IconX,
} from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { initials } from '@/lib/types';
import { NotificationBell } from './NotificationBell';

/**
 * Tabler vertical layout: black sidebar (aside.navbar-vertical, the only nav directly in .page)
 * + white top bar inside .page-wrapper + page content.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, can } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);     // user dropdown
  const [sidebarOpen, setSidebarOpen] = useState(false); // sidebar on phones

  // close menus when the page changes
  useEffect(() => {
    setMenuOpen(false);
    setSidebarOpen(false);
  }, [path]);

  if (path === '/login') return <>{children}</>;

  function logout() {
    localStorage.removeItem('token');
    window.location.href = '/login';
  }

  const sections = [
    {
      title: 'Tenders',
      items: [
        { href: '/', label: 'Dashboard', icon: <IconLayoutDashboard size={20} stroke={1.75} />, show: true },
        { href: '/tenders/new', label: 'New tender', icon: <IconFilePlus size={20} stroke={1.75} />, show: can('tender.create') },
      ],
    },
    {
      title: 'Administration',
      items: [
        { href: '/users', label: 'Users', icon: <IconUsers size={20} stroke={1.75} />, show: can('users.manage') },
      ],
    },
  ];

  const isActive = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));

  return (
    <div className="page">
      {/* Sidebar */}
      <aside className="navbar navbar-vertical navbar-expand-lg tender-sidebar" data-bs-theme="dark">
        <div className="container-fluid">
          <button
            type="button"
            className="navbar-toggler"
            aria-label={sidebarOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(!sidebarOpen)}
          >
            {sidebarOpen ? <IconX size={22} /> : <IconMenu2 size={22} />}
          </button>
          <Link href="/" className="navbar-brand navbar-brand-autodark tender-brand">
            Tender <span>Dashboard</span>
          </Link>
          <div className={`collapse navbar-collapse ${sidebarOpen ? 'show' : ''}`} id="sidebar-menu">
            <ul className="navbar-nav pt-lg-3">
              {sections.map((sec) => {
                const items = sec.items.filter((i) => i.show);
                if (!items.length) return null;
                return (
                  <li key={sec.title} className="nav-item">
                    <div className="tender-nav-heading">{sec.title}</div>
                    <ul className="navbar-nav">
                      {items.map((i) => (
                        <li key={i.href} className={`nav-item ${isActive(i.href) ? 'active' : ''}`}>
                          <Link className="nav-link" href={i.href} aria-current={isActive(i.href) ? 'page' : undefined}>
                            <span className="nav-link-icon d-md-none d-lg-inline-block">{i.icon}</span>
                            <span className="nav-link-title">{i.label}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
            {user && (
              <div className="tender-sidebar-footer d-none d-lg-block">
                <div className="small text-secondary">Signed in as</div>
                <div className="text-white">{user.name}</div>
                <span className="badge bg-primary text-primary-fg mt-1">{user.role}</span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Top bar sits INSIDE .page-wrapper: if it were a direct child of .page next to the
          sidebar, Tabler would treat it as the horizontal navbar and hide the sidebar. */}
      <div className="page-wrapper">
        {/* Top bar */}
        <header className="navbar navbar-expand-md d-print-none tender-topbar">
          <div className="container-xl">
            <div className="navbar-nav flex-row order-md-last ms-auto align-items-center gap-3">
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
                    <div className="text-body">{user?.name ?? ''}</div>
                    <div className="mt-1 small text-secondary">{user?.role ?? ''}</div>
                  </div>
                  <IconChevronDown size={16} className="ms-1 text-secondary align-self-center" />
                </button>
                {menuOpen && (
                  <div className="dropdown-menu dropdown-menu-end dropdown-menu-arrow show user-menu">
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
        {children}
      </div>
    </div>
  );
}
