'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';

export interface Fullscreen {
  /** True while the document is in fullscreen (the wrapper or the document root). */
  active: boolean;
  enter: () => void;
  exit: () => void;
}

/**
 * Fullscreen for one element, with a graceful fallback.
 *
 * `requestFullscreen` needs a user gesture and is rejected outright in some
 * embedded contexts, so a rejection is not an error worth surfacing — TV mode
 * still renders as a `fixed inset-0` overlay. We only log the rejection so it
 * is never silently swallowed.
 */
export function useFullscreen(ref: RefObject<HTMLElement | null>): Fullscreen {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const onChange = () => setActive(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [ref]);

  const enter = useCallback(() => {
    const el = ref.current;
    // No API, or the document forbids it — the caller's fixed overlay stands in.
    if (!el?.requestFullscreen || !document.fullscreenEnabled) return;
    el.requestFullscreen().catch((error: unknown) => {
      console.warn('[management-dashboard] fullscreen request rejected (needs a user gesture), using overlay', error);
    });
  }, [ref]);

  const exit = useCallback(() => {
    if (typeof document === 'undefined' || !document.fullscreenElement) return;
    document.exitFullscreen().catch((error: unknown) => {
      console.error('[management-dashboard] exit fullscreen failed', error);
    });
  }, []);

  return { active, enter, exit };
}
