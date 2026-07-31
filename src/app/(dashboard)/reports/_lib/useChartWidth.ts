'use client';

import { useEffect, useRef, useState } from 'react';

/** Narrowest viewBox we'll lay a chart out in, so tiny phones stay readable. */
const MIN_WIDTH = 300;

/**
 * Measures the chart's container so the SVG viewBox can match it 1:1.
 *
 * A fixed viewBox scaled to fit is the wrong tool here: on a wide card the plot
 * is magnified (huge type, fat bars), on a phone it's shrunk to an unreadable
 * band. Matching the viewBox to the measured width means the scale is always 1,
 * so axis text renders at its real size and bar spacing and label thinning are
 * computed for the width the reader actually has.
 *
 * Returns the fallback until the first measurement lands (SSR and first paint).
 */
export function useChartWidth(fallback: number): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width;
      if (measured && measured > 0) setWidth(Math.round(measured));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, Math.max(MIN_WIDTH, width ?? fallback)];
}
