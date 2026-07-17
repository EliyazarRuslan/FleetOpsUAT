'use client';

import { useEffect } from 'react';

/**
 * Locks page (body) scrolling while `locked` is true — standard modal
 * behavior so wheel/touch scroll can't move the page behind a fixed
 * overlay. Restores the previous value when unlocked/unmounted.
 */
export function useLockBodyScroll(locked: boolean = true): void {
  useEffect(() => {
    if (!locked) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [locked]);
}
