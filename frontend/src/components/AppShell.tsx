'use client';

import {
  IconBuilding, IconCalendar, IconCertificate, IconChartBar, IconChecklist, IconFiles, IconId, IconKey, IconLayoutKanban, IconListCheck, IconLogout,
  IconMenu2, IconMoon, IconPackage, IconSettings, IconShieldLock, IconSun, IconSwords, IconTool, IconTruckDelivery, IconUsers,
} from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useState } from 'react';
import { api, PUBLIC_PATHS } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { usePopover } from '@/lib/popover';
import { initials } from '@/lib/types';
import { NotificationBell } from './NotificationBell';
import { SavedToast } from './ui';
import { Breadcrumbs, GlobalSearch } from './TopBar';

const THEME_KEY = 'theme-tender';
const SIDEBAR_KEY = 'sidebar-tender';
const MOBILE = '(max-width: 860px)';

/** Harbor layout: .app grid → black sidebar (.sb) + main column (.tb top bar, .ct content). */
export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, can } = useAuth();
  const [navOpen, setNavOpen] = useState(false);
  const { open: menuOpen, toggle: setMenuOpen, ref: menuRef } = usePopover('account');
  const [dark, setDark] = useState(false);
  const [workCount, setWorkCount] = useState(0);

  // My work badge: tasks waiting on this user (refreshed when the page changes)
  useEffect(() => {
    // Not on the sign-in / password pages, and not before a new user has set their own password
    if (!user || user.mustChangePassword || PUBLIC_PATHS.includes(path) || path === '/set-password') return;
    api<{ tasks: { locked: boolean }[] }>('/me/work').then((w) => setWorkCount(w.tasks.filter((t) => !t.locked).length)).catch(() => {});
  }, [user, path]);

  // Number boxes: the mouse wheel scrolls the page, never changes the value
  useEffect(() => {
    const wheel = () => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && el.type === 'number') el.blur();
    };
    document.addEventListener('wheel', wheel, { passive: true });
    return () => document.removeEventListener('wheel', wheel);
  }, []);

  // light / dark theme, remembered per browser (Harbor's data-theme switch)
  useEffect(() => {
    try {
      setDark(localStorage.getItem(THEME_KEY) === 'dark');
    } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);

  // Sidebar: on a phone it slides in over the page (.nav-open); on a laptop ☰ collapses it to a
  // 60 px strip of icons (.sb-collapsed), remembered per user (brief v2, 8 Dec).
  // Starts as the page was drawn: the script in layout.tsx sets the class before the first paint,
  // so the sidebar never opens and snaps shut when a page loads.
  const [collapsed, setCollapsed] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('sb-collapsed'));
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE).matches);
  const sidebarKey = `${SIDEBAR_KEY}:${user?.id ?? 'anon'}`;
  useEffect(() => {
    if (!user) return; // wait for the user; never fall back to "open" in between
    try {
      const v = localStorage.getItem(sidebarKey);
      if (v) setCollapsed(v === 'hidden');
    } catch {}
  }, [sidebarKey, user]);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE);
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  useLayoutEffect(() => {
    document.body.classList.toggle('nav-open', mobile && navOpen);
    document.documentElement.classList.toggle('sb-collapsed', !mobile && collapsed);
  }, [navOpen, collapsed, mobile]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const sidebarShown = mobile ? navOpen : !collapsed;
  function setSidebar(show: boolean) {
    if (mobile) return setNavOpen(show);
    setCollapsed(!show);
    try {
      localStorage.setItem(sidebarKey, show ? 'shown' : 'hidden');
      localStorage.setItem(SIDEBAR_KEY, show ? 'shown' : 'hidden'); // last choice on this browser, read before the first paint
    } catch {}
  }
  useEffect(() => {
    setNavOpen(false);
    setMenuOpen(false);
  }, [path]);

  // Sign-in and password pages have no menu
  if (PUBLIC_PATHS.includes(path) || path === '/set-password') return <>{children}</>;

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    try {
      localStorage.setItem(THEME_KEY, next ? 'dark' : 'light');
    } catch {}
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {}); // clears the session cookie, signs out everywhere
    window.location.href = '/login';
  }

  // Menu (brief Part C), in this order; only what the user's role can view
  const sections = [
    {
      title: '',
      items: [
        { href: '/', label: 'My Work', icon: <IconChecklist className="i" stroke={1.8} />, show: true, badge: workCount },
      ],
    },
    {
      title: 'Bid Flow',
      items: [
        { href: '/bids', label: 'Bids', icon: <IconLayoutKanban className="i" stroke={1.8} />, show: can('bid_upload.view') },
        { href: '/tech-desk', label: 'Tech Desk', icon: <IconTool className="i" stroke={1.8} />, show: can('tech_review.view') || can('costing.view') || can('tec_tech.edit') },
        { href: '/evaluation', label: 'Evaluation', icon: <IconListCheck className="i" stroke={1.8} />, show: can('apply.view') || can('tec_team.view') || can('final_prices.view') },
        { href: '/orders', label: 'Supply Orders', icon: <IconTruckDelivery className="i" stroke={1.8} />, show: ['supply_orders.view', 'delivery.view', 'atp.view', 'payment.view'].some(can) },
        { href: '/final-bom', label: 'Final BOM', icon: <IconPackage className="i" stroke={1.8} />, show: can('final_bom.view') },
      ],
    },
    {
      title: 'Records',
      items: [
        { href: '/customers', label: 'Customers', icon: <IconBuilding className="i" stroke={1.8} />, show: can('customers.view') },
        { href: '/competitors', label: 'Competitors', icon: <IconSwords className="i" stroke={1.8} />, show: can('competitors.view') },
        { href: '/calendar', label: 'Calendar', icon: <IconCalendar className="i" stroke={1.8} />, show: true },
        { href: '/documents', label: 'Documents', icon: <IconFiles className="i" stroke={1.8} />, show: can('documents.view') },
        { href: '/company-documents', label: 'Company Documents', icon: <IconCertificate className="i" stroke={1.8} />, show: can('company_docs.view') },
        { href: '/employee-documents', label: 'Employee Documents', icon: <IconId className="i" stroke={1.8} />, show: can('employee_docs.view') },
        { href: '/reports', label: 'Reports', icon: <IconChartBar className="i" stroke={1.8} />, show: can('reports.view') },
      ],
    },
    {
      title: 'Admin',
      items: [
        { href: '/roles', label: 'Roles & Permissions', icon: <IconShieldLock className="i" stroke={1.8} />, show: can('users.view') },
        { href: '/users', label: 'Users', icon: <IconUsers className="i" stroke={1.8} />, show: can('users.view') },
        { href: '/settings', label: 'Settings', icon: <IconSettings className="i" stroke={1.8} />, show: can('settings.view') },
      ],
    },
  ];
  const isActive = (href: string) => (href === '/' ? path === '/' : path.startsWith(href) || (href === '/bids' && path.startsWith('/tenders/new')));

  return (
    <div className="app">
      <aside className="sb" id="sidebar" aria-label="Main navigation" aria-hidden={(mobile && !navOpen) || undefined}>
        <div className="sb-head">
          <Link className="brand" href="/" aria-label="insideFPV Tender Dashboard, My work">
            <img src="/brand/insidefpv-logomark.png" alt="" width={34} height={34} />
            <span>
              INSIDE FPV<small>Tender Dashboard</small>
            </span>
          </Link>
          <button type="button" className="sb-close" aria-label="Collapse or expand the sidebar" title="Collapse or expand the sidebar"
            aria-expanded={sidebarShown} aria-controls="sidebar" onClick={() => setSidebar(!sidebarShown)}>
            <IconMenu2 className="i" stroke={1.8} />
          </button>
        </div>
        <nav className="nav">
          {sections.map((sec) => {
            const items = sec.items.filter((i) => i.show);
            if (!items.length) return null;
            return (
              <div key={sec.title} className="nav">
                {sec.title && <div className="lbl">{sec.title}</div>}
                {items.map((i) => {
                  const badge = 'badge' in i ? Number(i.badge) : 0; // only "My work" has one
                  return (
                  <Link key={i.href} href={i.href} aria-current={isActive(i.href) ? 'page' : undefined} title={i.label}>
                    {i.icon}
                    <span>{i.label}</span>
                    {badge > 0 && <span className="nbadge" aria-label={`${badge} tasks`}>{badge}</span>}
                  </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
        {user && (
          <div className="foot">
            <b>{user.name}</b>
            {user.viewAs ? `Viewing as ${user.role}` : (user.roles ?? [user.role]).join(' + ')}
            <br />
            <button type="button" onClick={logout}>Sign Out</button>
          </div>
        )}
      </aside>
      {navOpen && <div className="scrim" onClick={() => setNavOpen(false)} />}

      <div className="main">
        {user?.viewAs && (
          <div className="viewas" role="status">
            Viewing as <b>{user.viewAs.role}</b>: you see exactly what this role sees, and nothing can be changed.
            <button type="button" className="btn sm" onClick={async () => { await api('/auth/view-as/stop', { method: 'POST' }).catch(() => {}); window.location.href = '/roles'; }}>Stop Viewing As</button>
          </div>
        )}
        <header className="tb">
          {/* Phones: ☰ opens the slide-in menu. Laptops use the ☰ in the sidebar itself */}
          {mobile && !navOpen && (
            <button type="button" className="ib burger" aria-label="Open menu" aria-expanded={false} aria-controls="sidebar" onClick={() => setSidebar(true)}>
              <IconMenu2 className="i" stroke={1.8} />
            </button>
          )}
          <Breadcrumbs path={path} sections={sections} />
          <GlobalSearch sections={sections} />
          <button type="button" className="ib" aria-label={dark ? 'Switch to Light Theme' : 'Switch to Dark Theme'} onClick={toggleTheme}>
            {dark ? <IconSun className="i" stroke={1.8} /> : <IconMoon className="i" stroke={1.8} />}
          </button>
          <NotificationBell />
          <div className="pos" ref={menuRef}>
            <button type="button" className="av" aria-label="Account menu" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen()}>
              {user ? initials(user.name) : ''}
            </button>
            {menuOpen && (
              <div className="card dd menu">
                <div className="hd">
                  <div className="who-name">
                    <b>{user?.name}</b>
                    <small>{user?.role}</small>
                  </div>
                </div>
                <Link href="/set-password" className="menu-link" onClick={() => setMenuOpen(false)}>
                  <IconKey className="i" stroke={1.8} /> Change password
                </Link>
                <button type="button" onClick={logout}>
                  <IconLogout className="i" stroke={1.8} /> Sign out
                </button>
              </div>
            )}
          </div>
        </header>
        <main className="ct" id="main">
          {children}
        </main>
        <SavedToast />
      </div>
    </div>
  );
}
