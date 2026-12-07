'use client';

import { useEffect } from 'react';

export const DISCARD_MESSAGE = 'You have unsaved changes. Leave without saving them?';

/**
 * Warns before unsaved changes are lost (audit A14): on reload / closing the tab, and on
 * clicking any link inside the app (the sidebar etc.).
 */
export function useUnsavedPrompt(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // browsers show their own wording
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || e.defaultPrevented) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      if (!window.confirm(DISCARD_MESSAGE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', onClick, true); // before Next's link handler
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);
}

/** For switching what's being edited on the same page: true if it's fine to continue. */
export const okToDiscard = (dirty: boolean) => !dirty || window.confirm(DISCARD_MESSAGE);
