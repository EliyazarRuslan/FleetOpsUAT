'use client';

import { useEffect, useState } from 'react';

/**
 * The band of the screen that counts as "being looked at": below the sticky
 * header and the jump strip, down to a little past the middle.
 */
const VIEW_BAND = '-18% 0px -45% 0px';

/** First id, in form order, whose section is on screen; null when none is. */
export function firstInView(order: readonly string[], inView: ReadonlySet<string>): string | null {
  return order.find((id) => inView.has(id)) ?? null;
}

/**
 * Which form section the reader is on, so the jump strip can mark it.
 * Null where the browser cannot observe (old webviews, tests).
 */
export function useSectionInView(ids: readonly string[]): string | null {
  const [inView, setInView] = useState<ReadonlySet<string>>(() => new Set());
  const key = ids.join('|');

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        setInView((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            if (e.isIntersecting) next.add(e.target.id);
            else next.delete(e.target.id);
          }
          return next;
        });
      },
      { rootMargin: VIEW_BAND },
    );
    for (const id of key.split('|')) {
      const el = id ? document.getElementById(id) : null;
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [key]);

  return firstInView(ids, inView);
}
