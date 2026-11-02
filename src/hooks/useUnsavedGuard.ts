'use client';

import { useEffect } from 'react';

/** The default confirm text, shared with navigations that are not anchors. */
export const UNSAVED_CHANGES_MESSAGE = 'You have unsaved changes. Leave without saving?';

/** Guards currently mounted AND dirty. Module-level so programmatic
 *  navigation (router.push from the top-bar search) can ask before leaving. */
let dirtyGuards = 0;

/** True while any mounted surface reports unsaved changes. */
export function hasUnsavedChanges(): boolean {
  return dirtyGuards > 0;
}

/**
 * Warn before losing unsaved staged edits. Covers both vectors:
 *   1. Browser-level nav (refresh / close / external URL) via `beforeunload`.
 *   2. In-app client nav (sidebar links) — the App Router has no route-change
 *      abort API, so we intercept internal <a> clicks in the capture phase and
 *      confirm before letting them through.
 */
export function useUnsavedGuard(
  isDirty: boolean,
  message = UNSAVED_CHANGES_MESSAGE,
): void {
  useEffect(() => {
    if (!isDirty) return undefined;
    dirtyGuards += 1;
    return () => {
      dirtyGuards -= 1;
    };
  }, [isDirty]);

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
