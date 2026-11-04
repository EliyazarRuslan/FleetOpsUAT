'use client';

import { useSyncExternalStore } from 'react';

/** Tailwind `lg` — the docked-panel breakpoint. */
export const DESKTOP_QUERY = '(min-width: 1024px)';

function mediaQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(DESKTOP_QUERY);
}

function subscribe(onChange: () => void): () => void {
  const mql = mediaQuery();
  if (!mql) return () => {};
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** Current lg+ match, read once outside React (false on the server or without matchMedia). */
export function matchesDesktop(): boolean {
  return mediaQuery()?.matches ?? false;
}

const getSnapshot = matchesDesktop;
const getServerSnapshot = () => false;

/** True at lg+ (docked assistant); false below (full-screen sheet). */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
