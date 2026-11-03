'use client';

import { useEffect, useState, type RefObject } from 'react';
import { tvScale, tvZoom } from './tvFit';

export interface TvFit {
  zoom: number;
  scale: number;
}

/**
 * Watches the kiosk stage and the band inside it. `zoom` (layout) follows the
 * stage width; `scale` (a transform, so it never re-flows the band) shrinks a
 * band that is still taller than the stage. State is only written from the
 * ResizeObserver callback.
 */
export function useTvFit(stageRef: RefObject<HTMLElement | null>, boxRef: RefObject<HTMLElement | null>): TvFit {
  const [fit, setFit] = useState<TvFit>({ zoom: 1, scale: 1 });

  useEffect(() => {
    const stage = stageRef.current;
    const box = boxRef.current;
    if (!stage || !box || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const next = { zoom: tvZoom(stage.clientWidth), scale: tvScale(stage.clientHeight, box.offsetHeight) };
      setFit((prev) => (prev.zoom === next.zoom && prev.scale === next.scale ? prev : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(box);
    return () => observer.disconnect();
  }, [stageRef, boxRef]);

  return fit;
}
