'use client';

import { useEffect } from 'react';

/** The default confirm text, shared with navigations that are not anchors. */
export const UNSAVED_CHANGES_MESSAGE = 'You have unsaved changes. Leave without saving?';

interface DirtyGuard {
  readonly message: string;
}

/** Guards currently mounted AND dirty, in registration order. Module-level so
 *  programmatic navigation (router.push from the top-bar search) can ask
 *  before leaving, and so several dirty guards share ONE set of listeners —
 *  leaving a page with both staged edits and unsaved column changes prompts
 *  once, with the first-registered guard's message. */
let dirtyGuards: readonly DirtyGuard[] = [];

/** True while any mounted surface reports unsaved changes. */
export function hasUnsavedChanges(): boolean {
  return dirtyGuards.length > 0;
}

function onBeforeUnload(e: BeforeUnloadEvent): void {
  e.preventDefault();
  e.returnValue = '';
}

function onClickCapture(e: MouseEvent): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return;
  }
  const first = dirtyGuards[0];
  if (!first) return;
  const target = e.target as HTMLElement | null;
  const anchor = target?.closest?.('a');
  if (!anchor) return;

  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#') || anchor.target === '_blank') return;

  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin) return; // external — beforeunload handles it
  if (url.pathname === window.location.pathname) return; // same page

  if (!window.confirm(first.message)) {
    e.preventDefault();
    e.stopPropagation();
  }
}

function register(guard: DirtyGuard): () => void {
  if (dirtyGuards.length === 0) {
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClickCapture, true);
  }
  dirtyGuards = [...dirtyGuards, guard];
  return () => {
    dirtyGuards = dirtyGuards.filter((g) => g !== guard);
    if (dirtyGuards.length === 0) {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClickCapture, true);
    }
  };
}

/**
 * Warn before losing unsaved staged edits. Covers both vectors:
 *   1. Browser-level nav (refresh / close / external URL) via `beforeunload`.
 *   2. In-app client nav (sidebar links) — the App Router has no route-change
 *      abort API, so we intercept internal <a> clicks in the capture phase and
 *      confirm before letting them through.
 * Every dirty guard shares one listener pair, so the user is asked once.
 */
export function useUnsavedGuard(
  isDirty: boolean,
  message = UNSAVED_CHANGES_MESSAGE,
): void {
  useEffect(() => {
    if (!isDirty) return undefined;
    return register({ message });
  }, [isDirty, message]);
}
