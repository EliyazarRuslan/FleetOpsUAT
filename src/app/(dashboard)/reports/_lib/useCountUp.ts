'use client';

import { useEffect, useRef, useState } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

// easeOutExpo — matches the --ease-out-expo curve the design system uses.
function easeOutExpo(t: number): number {
  return t === 1 ? 1 : 1 - 2 ** (-10 * t);
}

/**
 * Animates a figure from wherever it currently sits to `target`.
 *
 * Renders the final value immediately during SSR and whenever the reader asks
 * for reduced motion, so the number is never withheld — the animation is
 * decoration on top of a value that is already correct.
 */
export function useCountUp(target: number, duration = 600): number {
  const [display, setDisplay] = useState(target);
  const fromRef = useRef(target);

  useEffect(() => {
    const from = fromRef.current;
    if (from === target || prefersReducedMotion()) {
      fromRef.current = target;
      setDisplay(target);
      return;
    }

    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const value = from + (target - from) * easeOutExpo(progress);
      setDisplay(progress === 1 ? target : value);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
      }
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      // Leave the ref where the animation stopped so an interrupted count
      // resumes from what the reader last saw rather than snapping back.
      fromRef.current = target;
    };
  }, [target, duration]);

  return display;
}
