'use client';

// Pointer gestures on the diagram surface: tap (add a pin), one-finger pan
// when zoomed, horizontal swipe between views at 1×, two-finger pinch zoom
// (1–3×). Gesture bookkeeping lives in refs — it never needs a render.
import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { clampViewport, IDENTITY, panBy, pinchTo, windowToDiagram, type Viewport } from './viewport';

/** Movement under this many px is still a tap (fingers wobble). */
export const TAP_SLOP_PX = 8;
/** A swipe must travel this far horizontally to change view. */
export const SWIPE_MIN_PX = 56;

type Mode = 'idle' | 'pan' | 'swipe' | 'pinch';

interface Pt {
  sx: number;
  sy: number;
  x: number;
  y: number;
}

interface Options {
  svgRef: RefObject<SVGSVGElement | null>;
  enabled: boolean;
  onTap: (clientX: number, clientY: number) => void;
  onSwipe: (direction: 'next' | 'prev') => void;
}

function rectOf(svg: SVGSVGElement | null) {
  const r = svg?.getBoundingClientRect();
  return r && r.width > 0 && r.height > 0 ? r : null;
}

export function useCanvasGestures({ svgRef, enabled, onTap, onSwipe }: Options) {
  const [viewport, setViewport] = useState<Viewport>(IDENTITY);
  const vpRef = useRef<Viewport>(IDENTITY);
  const pointers = useRef(new Map<number, Pt>());
  const mode = useRef<Mode>('idle');
  const pinchStart = useRef<{ d: number; scale: number; anchor: { x: number; y: number } } | null>(null);

  const commit = useCallback((next: Viewport) => {
    const v = clampViewport(next);
    vpRef.current = v;
    setViewport(v);
  }, []);
  const resetZoom = useCallback(() => commit(IDENTITY), [commit]);

  const startPinch = () => {
    const rect = rectOf(svgRef.current);
    const [a, b] = [...pointers.current.values()];
    if (!rect || !a || !b) return;
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const fx = ((a.x + b.x) / 2 - rect.left) / rect.width;
    const fy = ((a.y + b.y) / 2 - rect.top) / rect.height;
    pinchStart.current = { d, scale: vpRef.current.scale, anchor: windowToDiagram(vpRef.current, fx, fy) };
    mode.current = 'pinch';
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) startPinch();
  };

  const movePinch = (rect: DOMRect) => {
    const start = pinchStart.current;
    const [a, b] = [...pointers.current.values()];
    if (!start || !a || !b) return;
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const fx = ((a.x + b.x) / 2 - rect.left) / rect.width;
    const fy = ((a.y + b.y) / 2 - rect.top) / rect.height;
    commit(pinchTo(start.anchor, (start.scale * d) / start.d, fx, fy));
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    const rect = rectOf(svgRef.current);
    if (!rect) return;
    if (mode.current === 'pinch') return movePinch(rect);
    if (mode.current === 'idle' && Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_SLOP_PX) {
      mode.current = vpRef.current.scale > 1 ? 'pan' : 'swipe';
    }
    if (mode.current === 'pan') commit(panBy(vpRef.current, dx, dy, rect.width, rect.height));
  };

  const finish = (e: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (!p) return;
    if (!cancelled && pointers.current.size === 0) {
      const dx = p.x - p.sx;
      const dy = p.y - p.sy;
      if (mode.current === 'idle') onTap(p.x, p.y);
      else if (mode.current === 'swipe' && Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        onSwipe(dx < 0 ? 'next' : 'prev');
      }
    }
    // A pinch that drops to one finger must not turn into a tap or a pan.
    if (pointers.current.size === 0) {
      mode.current = 'idle';
      pinchStart.current = null;
    }
  };

  return {
    viewport,
    resetZoom,
    zoomBy: (factor: number) => commit({ ...vpRef.current, scale: vpRef.current.scale * factor }),
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (e: ReactPointerEvent<SVGSVGElement>) => finish(e, false),
      onPointerCancel: (e: ReactPointerEvent<SVGSVGElement>) => finish(e, true),
    },
  };
}
