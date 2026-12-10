'use client';

/**
 * ERP list view (brief v2 mockups 02, 03, 06, 11, 12, 14): a group-by column on the left with
 * counts, a filter bar, a dense table with checkboxes, sort, and 20 / 100 / 500 / 2500 rows.
 * Pages describe their groups, filters and columns; this does the rest.
 */

import { IconArrowDown, IconArrowLeft, IconArrowUp, IconX } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

export interface LvColumn<T> { key: string; label: string; num?: boolean; title?: boolean; render: (r: T) => React.ReactNode }
/**
 * A clickable number card above the table (brief v2, 8 Dec): label, count, short note. Clicking it
 * filters the table; clicking again or the chip's × clears it. `tone` colours the count when it needs action.
 */
export interface LvCard<T> { key: string; label: string; match: (r: T) => boolean; note?: string | ((matched: T[]) => string); tone?: 'bad' | 'warn' }
export type LvFilter<T> =
  | { key: string; label: string; kind: 'text'; value: (r: T) => (string | null | undefined)[] }
  | { key: string; label: string; kind: 'select'; options: { value: string; label: string }[]; match: (r: T, v: string) => boolean };

export function ListHead(props: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="lv-head">
      <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
        <h1>{props.title}</h1>
        {props.sub && <span className="muted" style={{ fontSize: 13 }}>{props.sub}</span>}
      </div>
      {props.children && <div className="row">{props.children}</div>}
    </div>
  );
}

export function ListView<T>(props: {
  rows: T[] | null;
  rowKey: (r: T) => string;
  /** Row click: a link, or a handler (e.g. open a panel) */
  href?: (r: T) => string;
  onRow?: (r: T) => void;
  selectedKey?: string | null;
  /** 3–5 number cards above the table (no left group-by panel) */
  cards: LvCard<T>[];
  filters: LvFilter<T>[];
  columns: LvColumn<T>[];
  sort: { label: string; value: (r: T) => string | number | null | undefined; desc?: boolean };
  empty: React.ReactNode;
  note?: React.ReactNode;
  /** Shown under the table */
  below?: React.ReactNode;
  /** The selected row, opened in the page in place of the list (Back returns to the list as it was) */
  panel?: React.ReactNode;
  onClosePanel?: () => void;
  /** "Back to …" label, e.g. "Customers" */
  backLabel?: string;
  /** Wide tables: scroll sideways inside the card instead of squeezing the columns */
  scrollX?: boolean;
}) {
  const router = useRouter();
  const all = props.rows ?? [];
  const [card, setCard] = useState<string | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [asc, setAsc] = useState(!props.sort.desc);
  const [pageSize, setPageSize] = useState(50);
  const [checked, setChecked] = useState<string[]>([]);

  const activeCard = props.cards.find((c) => c.key === card) ?? null;
  const groupFn = useMemo(() => activeCard?.match ?? (() => true), [activeCard]);
  const lower = (s: string) => s.trim().toLowerCase();
  const shown = all
    .filter(groupFn)
    .filter((r) => props.filters.every((flt) => {
      const v = f[flt.key];
      if (!v) return true;
      return flt.kind === 'text' ? flt.value(r).some((x) => x?.toLowerCase().includes(lower(v))) : flt.match(r, v);
    }))
    .sort((a, b) => {
      const x = props.sort.value(a), y = props.sort.value(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return asc ? c : -c;
    });
  const page = shown.slice(0, pageSize);
  const active = Object.values(f).filter(Boolean).length + (activeCard ? 1 : 0);

  const open = !!props.panel;
  return (
    <>
    {open && <OpenRecord label={props.backLabel} onBack={props.onClosePanel}>{props.panel}</OpenRecord>}
    {/* Kept mounted while a record is open, so filters, group and page size are as they were on Back */}
    <div className="lv" style={open ? { display: 'none' } : undefined}>
      <NumberCards cards={props.cards} rows={all} active={card} onPick={(k) => setCard(card === k ? null : k)} />

      <div className="lv-col">
        <div className="card lv-main">
          <div className="lv-filters">
            {props.filters.map((flt) => flt.kind === 'text' ? (
              <input key={flt.key} aria-label={flt.label} placeholder={flt.label} value={f[flt.key] ?? ''} onChange={(e) => setF({ ...f, [flt.key]: e.target.value })} />
            ) : (
              <select key={flt.key} aria-label={flt.label} value={f[flt.key] ?? ''} onChange={(e) => setF({ ...f, [flt.key]: e.target.value })}>
                <option value="">{flt.label}</option>
                {flt.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ))}
            <span className="grow" />
            <button type="button" className="btn" disabled={!active} title={active ? 'Clear filters' : undefined}
              onClick={() => { setF({}); setCard(null); }}>
              Filter {active > 0 && <span className="cnt">{active}</span>}
            </button>
            <button type="button" className="btn" aria-label={`Sort by ${props.sort.label}, ${asc ? 'ascending' : 'descending'}`} onClick={() => setAsc(!asc)}>
              {asc ? <IconArrowUp size={14} /> : <IconArrowDown size={14} />} {props.sort.label}
            </button>
          </div>
          {(props.note || activeCard) && (
            <div className="lv-note">
              {activeCard && (
                <span className="fchip">{activeCard.label}
                  <button type="button" aria-label={`Clear ${activeCard.label}`} onClick={() => setCard(null)}><IconX size={12} stroke={2} /></button>
                </span>
              )}
              {props.note}
            </div>
          )}
          {props.rows && !shown.length ? <div className="empty">{props.empty}</div> : (
            <div className={props.scrollX ? 'lv-scroll' : 'lv-noscroll'}>
            <table className="lv-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}><input type="checkbox" aria-label="Select all" checked={!!page.length && page.every((r) => checked.includes(props.rowKey(r)))}
                    onChange={(e) => setChecked(e.target.checked ? page.map(props.rowKey) : [])} /></th>
                  {props.columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {page.map((r) => {
                  const k = props.rowKey(r);
                  return (
                    <tr key={k} className={props.selectedKey === k ? 'sel' : ''}
                      onClick={() => (props.onRow ? props.onRow(r) : props.href && router.push(props.href(r)))}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label="Select row" checked={checked.includes(k)}
                          onChange={(e) => setChecked(e.target.checked ? [...checked, k] : checked.filter((x) => x !== k))} />
                      </td>
                      {props.columns.map((c) => <td key={c.key} className={c.num ? 'num' : c.title ? 'title' : ''}>{c.render(r)}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
          <div className="lv-foot">
            <div className="seg" role="group" aria-label="Rows per page">
              {[50, 100, 500, 2500].map((n) => <button key={n} type="button" aria-pressed={pageSize === n} onClick={() => setPageSize(n)}>{n}</button>)}
            </div>
            <span className="muted">{page.length} of {shown.length}</span>
          </div>
        </div>
        {props.below}
      </div>
    </div>
    </>
  );
}

/**
 * A record opened from a list, in the page itself. The browser's Back button and Esc also return
 * to the list.
 */
function OpenRecord({ children, label, onBack }: { children: React.ReactNode; label?: string; onBack?: () => void }) {
  useEffect(() => {
    window.scrollTo({ top: 0 });
    window.history.pushState({ lvRecord: true }, '');
    let popped = false;
    const onPop = () => { popped = true; onBack?.(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.modal-bg')) window.history.back(); };
    window.addEventListener('popstate', onPop);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('keydown', onKey);
      // Closed by the page itself (e.g. the record was deleted): take back the history entry we added
      if (!popped && window.history.state?.lvRecord) window.history.back();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="lv-record">
      <button type="button" className="btn ghost sm" onClick={() => window.history.back()}>
        <IconArrowLeft className="i" stroke={1.8} /> Back{label ? ` to ${label}` : ''}
      </button>
      {children}
    </div>
  );
}

/** Right-hand panel for the selected row; Esc, ✕ or a click outside closes it. */
export function SidePanel({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  useEffect(() => {
    // A pop-up opened from the panel closes first; Esc then closes the panel
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.modal-bg')) onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="lv-scrim" onClick={onClose} />
      <aside className="lv-panel" role="dialog" aria-modal="false">
        {onClose && <button type="button" className="btn ghost sm lv-panel-x" onClick={onClose} aria-label="Close"><IconX className="i" stroke={1.8} /></button>}
        {children}
      </aside>
    </>
  );
}

/** Small round initials + name, as in the mockups' "Assigned" column. */
export function Who({ name }: { name: string | null | undefined }) {
  if (!name) return <span className="muted">—</span>;
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  return <span className="who"><span className="av sm">{ini}</span>{name}</span>;
}

/** The row of clickable number cards above a list (shared by the Bids page). */
export function NumberCards<T>({ cards, rows, active, onPick }: { cards: LvCard<T>[]; rows: T[]; active: string | null; onPick: (key: string) => void }) {
  if (!cards.length) return null;
  return (
    <div className="ncards" role="group" aria-label="Filter by">
      {cards.map((c) => {
        const matched = rows.filter(c.match);
        const n = matched.length;
        const note = typeof c.note === 'function' ? c.note(matched) : c.note;
        return (
          <button key={c.key} type="button" className={`ncard ${active === c.key ? 'on' : ''}`} aria-pressed={active === c.key} onClick={() => onPick(c.key)}>
            <span className="l">{c.label}</span>
            <span className={`n ${n > 0 && c.tone ? c.tone : ''}`}>{n}</span>
            {note && <span className="s">{note}</span>}
          </button>
        );
      })}
    </div>
  );
}
