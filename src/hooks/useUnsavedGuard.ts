'use client';

import { useEffect } from 'react';

/**
 * Warn before losing unsaved staged edits. Covers both vectors:
 *   1. Browser-level nav (refresh / close / external URL) via `beforeunload`.
 *   2. In-app client nav (sidebar links) — the App Router has no route-change
 *      abort API, so we intercept internal <a> clicks in the capture phase and
 *      confirm before letting them through.
 */
export function useUnsavedGuard(
  isDirty: boolean,
  message = 'You have unsaved changes. Leave without saving?',
): void {
  useEffect(() => {
    if (!isDirty) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    const onClickCapture = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a');
      if (!anchor) return;

      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || anchor.target === '_blank') return;

      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return; // external — beforeunload handles it
      if (url.pathname === window.location.pathname) return; // same page

      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClickCapture, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClickCapture, true);
    };
  }, [isDirty, message]);
}
