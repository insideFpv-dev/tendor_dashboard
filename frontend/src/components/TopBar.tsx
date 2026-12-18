'use client';

import { IconSearch } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';

type Section = { title: string; items: { href: string; label: string; show: boolean }[] };

/**
 * Pages with a record (a bid, an order) add its name to the breadcrumb:
 *   setCrumb('GEM/2026/B/8247394')   — cleared when the page changes.
 */
export function setCrumb(label: string | null) {
  window.dispatchEvent(new CustomEvent('crumb', { detail: label }));
}

const TITLES: Record<string, string> = {
  tenders: 'Bids', new: 'Upload a Bid', orders: 'Supply Orders', settings: 'Settings',
};

/** "Bid Flow / Bids / GEM/2026/B/…" (ERP desk style), from the menu and the current path. */
export function Breadcrumbs({ path, sections }: { path: string; sections: Section[] }) {
  const [record, setRecord] = useState<string | null>(null);
  useEffect(() => {
    setRecord(null);
    const on = (e: Event) => setRecord((e as CustomEvent<string | null>).detail);
    window.addEventListener('crumb', on);
    return () => window.removeEventListener('crumb', on);
  }, [path]);

  const first = '/' + (path.split('/')[1] ?? '');
  const base = first === '/tenders' ? '/bids' : first;
  const sec = sections.find((s) => s.items.some((i) => i.href === base && base !== '/'));
  const item = sec?.items.find((i) => i.href === base);
  const parts: { label: string; href?: string }[] = [];
  if (path === '/') parts.push({ label: 'My Work' });
  else {
    if (sec?.title) parts.push({ label: sec.title.replace(/\b\w/g, (c) => c.toUpperCase()), href: '/' });
    parts.push({ label: item?.label ?? TITLES[path.split('/')[1] ?? ''] ?? '', href: path.split('/').length > 2 ? base : undefined });
    if (path === '/tenders/new') parts.push({ label: 'Upload a Bid' });
    else if (record) parts.push({ label: record });
  }
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {parts.filter((p) => p.label).map((p, i, all) => (
        <span key={i}>
          {i > 0 && <span className="sep">/</span>}
          {p.href && i < all.length - 1 ? <Link href={p.href}>{p.label}</Link> : <b className={/^GEM\//.test(p.label) ? 'mono' : ''}>{p.label}</b>}
        </span>
      ))}
    </nav>
  );
}

interface Hit { label: string; sub: string; href: string; kind: 'Page' | 'Bid' | 'Order' }
interface SearchRow { id: string; bidNo: string; customerName: string | null; itemCategory: string | null; quantity: number | null }

/** Global search (Ctrl + G): pages by name, bids by number, customer or item, and supply orders. */
export function GlobalSearch({ sections }: { sections: Section[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [bids, setBids] = useState<SearchRow[] | null>(null);
  const [orders, setOrders] = useState<{ id: string; orderNo: string | null; tender: SearchRow }[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
      // Ctrl + G anywhere; "/" when not typing in a box
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function load() {
    setOpen(true);
    if (!bids) api<SearchRow[]>('/tenders').then(setBids).catch(() => setBids([]));
    if (!orders) api<{ orders: { id: string; orderNo: string | null; tender: SearchRow }[] }>('/orders').then((r) => setOrders(r.orders)).catch(() => setOrders([]));
  }

  const hits = useMemo<Hit[]>(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const has = (...v: (string | null | undefined)[]) => v.some((x) => x?.toLowerCase().includes(t));
    const pages: Hit[] = sections.flatMap((s) => s.items).filter((i) => i.show && has(i.label)).map((i) => ({ kind: 'Page', label: i.label, sub: 'Go to Page', href: i.href }));
    const b: Hit[] = (bids ?? []).filter((x) => has(x.bidNo, x.customerName, x.itemCategory)).slice(0, 6)
      .map((x) => ({ kind: 'Bid', label: x.bidNo, sub: [x.customerName, x.itemCategory && `${x.itemCategory} × ${x.quantity ?? '—'}`].filter(Boolean).join(' · '), href: `/tenders/${x.id}` }));
    const o: Hit[] = (orders ?? []).filter((x) => has(x.orderNo, x.tender.bidNo, x.tender.customerName)).slice(0, 4)
      .map((x) => ({ kind: 'Order', label: x.orderNo ?? x.tender.bidNo, sub: x.tender.customerName ?? x.tender.bidNo, href: `/orders/${x.id}` }));
    return [...pages.slice(0, 4), ...b, ...o];
  }, [q, bids, orders, sections]);

  function go(h: Hit | undefined) {
    if (!h) return;
    router.push(h.href);
    setQ('');
    setOpen(false);
    setFocused(false);
    input.current?.blur();
  }

  return (
    <div className={`gsearch${focused ? ' active' : ''}`} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setOpen(false); setFocused(false); } }}>
      {/* Dims the page while searching, so the box and its results stand out */}
      {focused && <div className="gs-scrim" aria-hidden onMouseDown={(e) => { e.preventDefault(); input.current?.blur(); setFocused(false); setOpen(false); }} />}
      <label>
        <IconSearch size={15} stroke={1.8} />
        <span className="sr">Search</span>
        <input ref={input} type="search" placeholder="Search or type a command ( / or Ctrl + G)" value={q}
          onFocus={() => { setFocused(true); load(); }} onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter') { e.preventDefault(); go(hits[active]); }
            if (e.key === 'Escape') { setOpen(false); setFocused(false); input.current?.blur(); }
          }}
          role="combobox" aria-expanded={open && hits.length > 0} aria-controls="gsearch-list" aria-autocomplete="list" />
      </label>
      {open && q.trim() && (
        <ul className="gsearch-list" id="gsearch-list" role="listbox">
          {!hits.length && <li className="muted">{bids ? 'Nothing Found' : 'Searching…'}</li>}
          {hits.map((h, i) => (
            <li key={`${h.kind}-${h.href}`} role="option" aria-selected={i === active} className={i === active ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); go(h); }} onMouseEnter={() => setActive(i)}>
              <span className="k">{h.kind}</span>
              <span className="grow"><b className={h.kind !== 'Page' ? 'mono' : ''}>{h.label}</b><small>{h.sub}</small></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
