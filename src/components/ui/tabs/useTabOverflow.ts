'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { fitTabs, type FitTabsResult } from './fitTabs';

const TAB_GAP = 4;
/** Horizontal padding of the pill track (p-1 on both sides). */
const TRACK_PADDING = 8;

/**
 * Measures a hidden copy of every tab against the visible track and splits
 * the tabs into inline vs "More". Re-measures on resize.
 */
export function useTabOverflow(count: number, activeIndex: number) {
  const trackRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState<FitTabsResult>(() => fitTabs({ widths: [], available: 0, moreWidth: 0, gap: TAB_GAP, activeIndex, count }));

  useLayoutEffect(() => {
    const track = trackRef.current;
    const measure = measureRef.current;
    if (!track || !measure) return;
    const recompute = () => {
      const nodes = Array.from(measure.children) as HTMLElement[];
      const moreNode = nodes.pop();
      setSplit(fitTabs({
        widths: nodes.map((n) => n.offsetWidth),
        available: track.clientWidth - TRACK_PADDING,
        moreWidth: moreNode?.offsetWidth ?? 0,
        gap: TAB_GAP,
        activeIndex,
        count,
      }));
    };
    recompute();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recompute);
    observer.observe(track);
    return () => observer.disconnect();
  }, [count, activeIndex]);

  return { trackRef, measureRef, split };
}
