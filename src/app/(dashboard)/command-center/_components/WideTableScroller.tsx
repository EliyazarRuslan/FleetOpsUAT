'use client';

import { useEffect, useRef, type ReactNode } from 'react';

interface WideTableScrollerProps {
  /** Panel shell id — for the section header's `aria-controls`. */
  id?: string;
  /** Panel shell — border, rounding, background. */
  className?: string;
  /** What the bar pans, for screen readers (e.g. the slot label). */
  label: string;
  children: ReactNode;
  /** Keep bounded boards in normal flow so the bar cannot cover lane cards. */
  sticky?: boolean;
}

/**
 * Panel for the board's wide tables, with a horizontal scrollbar that stays
 * reachable. The tables run wider than the viewport but also very tall — one
 * expanded job fills a screen — so the scroller's own bar sits below the fold
 * and panning meant scrolling to the bottom first. A slim proxy bar pins to
 * the bottom of the panel instead; scrollLeft is mirrored straight on the DOM
 * nodes, so panning never re-renders the board.
 */
export default function WideTableScroller({
  id,
  className,
  label,
  children,
  sticky = true,
}: WideTableScrollerProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const proxyRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const proxy = proxyRef.current;
    const spacer = spacerRef.current;
    if (!scroller || !proxy || !spacer) return;

    // Mirror the content width onto the spacer so both bars travel the same
    // distance, and drop the proxy entirely while the table fits.
    const measure = () => {
      spacer.style.width = `${scroller.scrollWidth}px`;
      proxy.hidden = scroller.scrollWidth <= scroller.clientWidth;
    };
    measure();
    // The scroller's own box changes on viewport resize; its children change
    // when rows expand or columns reveal, which moves scrollWidth without
    // touching the scroller.
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    for (const child of scroller.children) observer.observe(child);

    // Writing scrollLeft fires `scroll` on the other node — the flag stops
    // that echo from fighting the gesture.
    let mirroring = false;
    const mirror = (from: HTMLElement, to: HTMLElement) => () => {
      if (mirroring) return;
      mirroring = true;
      to.scrollLeft = from.scrollLeft;
      requestAnimationFrame(() => { mirroring = false; });
    };
    const onScrollerScroll = mirror(scroller, proxy);
    const onProxyScroll = mirror(proxy, scroller);
    scroller.addEventListener('scroll', onScrollerScroll, { passive: true });
    proxy.addEventListener('scroll', onProxyScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', onScrollerScroll);
      proxy.removeEventListener('scroll', onProxyScroll);
    };
  }, []);

  // clip-to-radius: row accents (TASK_ROW border-l rails, fresh glows) are
  // clipped to the panel's rounded corners instead of bleeding past the curve.
  // clip-path, not overflow-hidden, so the sticky scrollbar below keeps its
  // viewport-relative stickiness.
  return (
    <div id={id} className={`clip-to-radius ${className ?? ''}`.trim()}>
      {/* Native bar hidden: the proxy below is the one visible scrollbar, so
          the two never stack at the bottom of the panel. */}
      <div ref={scrollerRef} className="scrollbar-none overflow-x-auto">
        {children}
      </div>
      {/* Focusable so the arrow keys pan for keyboard users too — Chrome only
          scrolls a container that can take focus. Radius is inherited so the
          bar squares off nothing at the panel's rounded bottom. */}
      <div
        ref={proxyRef}
        role="group"
        tabIndex={0}
        aria-label={`Scroll ${label} sideways`}
        className={`${sticky ? 'sticky bottom-0' : 'relative'} z-10 overflow-x-auto overflow-y-hidden rounded-b-[inherit] border-t border-[var(--color-warm-border)] bg-[var(--color-cream)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal/40`}
      >
        <div ref={spacerRef} className="h-2.5" />
      </div>
    </div>
  );
}
