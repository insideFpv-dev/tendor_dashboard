'use client';

import { IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Employee } from '@/lib/types';

/**
 * Pick people: type to search the employee list (grouped by role), click to add.
 * Chosen people show as chips with ×. With `allowOthers`, a typed name that isn't an
 * employee can be added too (e.g. someone from the OEM going to the pre-bid).
 */
export function PeoplePicker(props: {
  label: string;
  options: Employee[];
  value: string[]; // employee ids
  onChange: (ids: string[]) => void;
  required?: boolean;
  preferRole?: string; // this role's people are listed first, e.g. "Tech"
  allowOthers?: boolean;
  placeholder?: string;
  emptyText?: string; // when there is nobody to pick
  hint?: React.ReactNode; // shown under the box
  others?: string[]; // names not in the employee list
  onOthersChange?: (names: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const others = props.others ?? [];

  // close when clicking outside
  useEffect(() => {
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const byId = useMemo(() => new Map(props.options.map((e) => [e.id, e])), [props.options]);
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    const list = props.options.filter(
      (e) => !props.value.includes(e.id) && (!q || e.name.toLowerCase().includes(q) || e.role.name.toLowerCase().includes(q)),
    );
    const rank = (e: Employee) => (props.preferRole && e.role.name === props.preferRole ? 0 : 1);
    return list.sort((a, b) => rank(a) - rank(b) || a.role.name.localeCompare(b.role.name) || a.name.localeCompare(b.name));
  }, [props.options, props.value, props.preferRole, q]);

  const typed = query.trim();
  const canAddOther =
    !!props.allowOthers && typed.length > 1 &&
    !props.options.some((e) => e.name.toLowerCase() === typed.toLowerCase()) &&
    !others.some((n) => n.toLowerCase() === typed.toLowerCase());
  const total = matches.length + (canAddOther ? 1 : 0);

  function pick(i: number) {
    if (i < matches.length) props.onChange([...props.value, matches[i].id]);
    else if (canAddOther) props.onOthersChange?.([...others, typed]);
    setQuery('');
    setActive(0);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, total - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && total > 0) { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'Backspace' && !query) {
      if (others.length) props.onOthersChange?.(others.slice(0, -1));
      else if (props.value.length) props.onChange(props.value.slice(0, -1));
    }
  }

  const oneRole = new Set(props.options.map((e) => e.role.name)).size <= 1; // no group headings then
  let lastRole = '';
  return (
    <div className="field full">
      <label className={props.required ? 'req' : ''} htmlFor={`${listId}-in`}>{props.label}</label>
      <div className="pp" ref={box}>
        <div className="pp-box" onClick={() => { setOpen(true); box.current?.querySelector('input')?.focus(); }}>
          {props.value.map((id) => {
            const e = byId.get(id);
            return (
              <span key={id} className="pp-chip">
                {e?.name ?? 'Unknown'} <small>{e?.role.name}</small>
                <button type="button" aria-label={`Remove ${e?.name}`} onClick={() => props.onChange(props.value.filter((x) => x !== id))}>
                  <IconX size={13} stroke={2} />
                </button>
              </span>
            );
          })}
          {others.map((n) => (
            <span key={`o-${n}`} className="pp-chip other">
              {n} <small>not an employee</small>
              <button type="button" aria-label={`Remove ${n}`} onClick={() => props.onOthersChange?.(others.filter((x) => x !== n))}>
                <IconX size={13} stroke={2} />
              </button>
            </span>
          ))}
          <span className="pp-in">
            <IconSearch size={15} stroke={1.8} aria-hidden />
            <input
              id={`${listId}-in`}
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              placeholder={props.placeholder ?? (props.allowOthers ? 'Search employees or type a name' : 'Search employees')}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
              onFocus={() => setOpen(true)}
              onKeyDown={onKey}
            />
          </span>
        </div>
        {open && (
          <ul className="pp-list" id={listId} role="listbox">
            {matches.map((e, i) => {
              const head = !oneRole && e.role.name !== lastRole ? (lastRole = e.role.name) : null;
              return (
                <li key={e.id} role="presentation">
                  {head && <div className="pp-group">{head}</div>}
                  <div role="option" aria-selected={i === active} className={`pp-opt${i === active ? ' on' : ''}`}
                    onMouseEnter={() => setActive(i)} onMouseDown={(ev) => { ev.preventDefault(); pick(i); }}>
                    {e.name}
                  </div>
                </li>
              );
            })}
            {canAddOther && (
              <li role="presentation">
                <div role="option" aria-selected={active === matches.length} className={`pp-opt add${active === matches.length ? ' on' : ''}`}
                  onMouseEnter={() => setActive(matches.length)} onMouseDown={(ev) => { ev.preventDefault(); pick(matches.length); }}>
                  <IconPlus size={15} stroke={2} /> Add “{typed}” (not an employee)
                </div>
              </li>
            )}
            {total === 0 && (
              <li className="pp-empty">
                {props.options.length === 0 && !(props.allowOthers && typed.length > 1)
                  ? (props.emptyText ?? 'No employees yet. Add them on the Users page.')
                  : q ? (props.allowOthers ? 'Type at least 2 letters to add a name' : 'No employee matches') : 'Everyone is already added'}
              </li>
            )}
          </ul>
        )}
      </div>
      {props.hint && <span className="hint">{props.hint}</span>}
    </div>
  );
}
