'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface TvCycle {
  /** Index of the tab currently on screen, always inside the list. */
  index: number;
  /** 0–1 progress through the current dwell, driven by rAF. */
  progress: number;
  /** Advance immediately and restart the dwell. */
  next: () => void;
}

export interface TvCycleOptions {
  intervalMs?: number;
  paused?: boolean;
  /** Pane to open on (e.g. the tab the viewer was on). Read once, on mount. */
  startIndex?: number;
}

const DEFAULT_INTERVAL_MS = 20_000;

/**
 * Auto-advance through `count` panes, publishing a 0–1 progress value for the
 * timer bar.
 *
 * The elapsed clock lives in refs and the rAF loop starts once, so pausing or
 * re-rendering never restarts the cycle. Progress is the only state the loop
 * writes, once per frame; nothing else is synced through an effect.
 */
export function useTvCycle(count: number, options: TvCycleOptions = {}): TvCycle {
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const paused = options.paused ?? false;

  const [rawIndex, setRawIndex] = useState(() => Math.max(0, options.startIndex ?? 0));
  const [progress, setProgress] = useState(0);

  const elapsedRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const pausedRef = useRef(paused);
  const intervalRef = useRef(intervalMs);
  const countRef = useRef(count);
  const shownRef = useRef(0);

  useEffect(() => {
    pausedRef.current = paused;
    intervalRef.current = intervalMs;
    countRef.current = count;
  }, [paused, intervalMs, count]);

  const next = useCallback(() => {
    elapsedRef.current = 0;
    shownRef.current = 0;
    setProgress(0);
    setRawIndex((i) => i + 1);
  }, []);

  useEffect(() => {
    let frame = 0;
    const tick = (now: number) => {
      const last = lastTickRef.current;
      lastTickRef.current = now;
      if (last !== null && !pausedRef.current && countRef.current > 1) {
        elapsedRef.current += now - last;
        if (elapsedRef.current >= intervalRef.current) {
          elapsedRef.current = 0;
          shownRef.current = 0;
          setRawIndex((i) => i + 1);
          setProgress(0);
        } else {
          // Publish ~1 % steps, not every frame: the bar is 2 px tall and the
          // kiosk body must not reconcile 60 times a second.
          const value = Math.floor((elapsedRef.current / intervalRef.current) * 100) / 100;
          if (value !== shownRef.current) {
            shownRef.current = value;
            setProgress(value);
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      lastTickRef.current = null;
    };
  }, []);

  // Derived, never stored: a revoked tab shrinking the list can't strand us.
  const index = count > 0 ? rawIndex % count : 0;
  return { index, progress, next };
}
