'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const EVENT = 'popover-open';

/**
 * Open/close state for a pop-over (notifications, account menu…), audit A12:
 * closes on Esc (focus goes back to its button) and on a click outside, and opening one
 * closes any other, so two are never open at once.
 */
export function usePopover(name: string) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // another pop-over opened → close this one
  useEffect(() => {
    const onOther = (e: Event) => (e as CustomEvent<string>).detail !== name && setOpen(false);
    window.addEventListener(EVENT, onOther);
    return () => window.removeEventListener(EVENT, onOther);
  }, [name]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      ref.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus();
    };
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const toggle = useCallback((next?: boolean) => {
    setOpen((cur) => {
      const v = next ?? !cur;
      if (v) window.dispatchEvent(new CustomEvent(EVENT, { detail: name }));
      return v;
    });
  }, [name]);

  return { open, toggle, ref };
}
