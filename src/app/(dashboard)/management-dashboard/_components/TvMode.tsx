'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DashTab } from '@/lib/managementDashboard/types';
import { tvStartIndex } from '../_lib/dashUrl';
import { useFullscreen } from '../_lib/useFullscreen';
import { useTvCycle } from '../_lib/useTvCycle';
import { CspDiv } from '@/components/security/Csp';
import { useTvFit } from '../_lib/useTvFit';

const CYCLE_MS = 20_000;

export interface TvModeTab {
  key: DashTab;
  label: string;
}

interface TvModeProps {
  /** Visible tabs in cycle order — already filtered by permission. */
  tabs: TvModeTab[];
  /** The tab the viewer was on — the cycle opens there. */
  initialTab: DashTab;
  /** Renders one band. Called for the active tab only. */
  render: (tab: DashTab) => ReactNode;
  onExit: () => void;
}

/**
 * Wallboard mode: charcoal kiosk that cycles the granted bands every 20 s.
 *
 * The wrapper carries `data-kiosk`, which `globals.css` uses to invert the card
 * surfaces and scale the type up for a wall-mounted screen. Fullscreen is
 * requested on mount; when the browser refuses (or has no Fullscreen API) the
 * same `fixed inset-0` overlay stands in, so the mode always works.
 *
 * The band is zoomed up for a far-away screen and shrunk to fit when it would
 * still run past the bottom (`useTvFit`), so the kiosk never scrolls.
 */
export default function TvMode({ tabs, initialTab, render, onExit }: TvModeProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const { enter, exit } = useFullscreen(wrapperRef);
  const { index, progress } = useTvCycle(tabs.length, { intervalMs: CYCLE_MS, paused, startIndex: tvStartIndex(tabs, initialTab) });
  const fit = useTvFit(stageRef, boxRef);

  // TvButton already requested fullscreen inside its click (a user gesture);
  // this covers a direct `?tv=1` link, where the browser may refuse and the
  // fixed overlay stands in.
  useEffect(() => {
    if (!document.fullscreenElement) enter();
  }, [enter]);

  // The listener is bound once; useEffectEvent keeps it reading the latest
  // onExit without re-subscribing every render.
  const handleExit = () => {
    exit();
    onExit();
  };
  const leave = useEffectEvent(handleExit);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') leave();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const active = tabs[index];
  // Referentially stable across progress/clock ticks, so React skips
  // reconciling the whole band 100 times per cycle.
  const body = useMemo(() => (active ? render(active.key) : null), [render, active]);

  return (
    <div
      ref={wrapperRef}
      data-kiosk
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-charcoal px-8 py-6 text-white"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <TvHeader title={active?.label ?? 'Management Dashboard'} paused={paused} onExit={handleExit} />
      <div
        className="mt-4 h-0.5 shrink-0 w-full overflow-hidden rounded-xs bg-white/10"
        role="progressbar"
        aria-label="Time until the next band"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
      >
        <CspDiv
          className="h-full w-full origin-left bg-[var(--color-primary-on-dark)] transition-transform duration-200 ease-linear"
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>

      <div ref={stageRef} className="mt-6 min-h-0 flex-1 overflow-hidden">
        <CspDiv ref={boxRef} className="origin-top" style={{ transform: fit.scale < 1 ? `scale(${fit.scale})` : undefined }}>
          <CspDiv style={{ zoom: fit.zoom }}>{body}</CspDiv>
        </CspDiv>
      </div>

      <p className="mt-4 shrink-0 text-center text-xs text-white/80">
        Esc or the Exit button leaves TV mode · hover to pause
      </p>
    </div>
  );
}

/** Wordmark, active band and the live SGT clock across the top of the kiosk. */
export function TvHeader({ title, paused, onExit }: { title: string; paused: boolean; onExit: () => void }) {
  const clock = useSgClock();

  return (
    <header className="flex flex-wrap items-baseline justify-between gap-4">
      <div className="flex items-baseline gap-4">
        {/* polish-allow:uppercase Fullscreen TV wordmark. */}
        <span className="text-sm font-bold tracking-[var(--tracking-label)] text-[var(--color-primary-on-dark)]">GOLDBELL</span>
        <span className="text-sm font-semibold text-white/70">FleetOps</span>
      </div>
      {/* polish-allow:page-title Fullscreen TV title is read at a distance. */}
      <h1 className="text-2xl font-bold text-white">{title}</h1>
      <div className="flex items-center gap-3">
        <span
          className={`inline-block h-2 w-2 rounded-xs bg-[var(--color-primary-on-dark)] ${paused ? '' : 'animate-pulse'}`}
          aria-hidden="true"
        />
        <span className="text-sm text-white/60">{paused ? 'Paused' : 'Live'}</span>
        <span className="text-tabular text-2xl font-semibold text-white">{clock}</span>
        <button
          type="button"
          onClick={onExit}
          // The unlayered interactive outline reads --color-focus even on chrome.
          className="interactive touch-hit ml-2 rounded-md border border-white/20 px-3 py-1 text-xs font-semibold text-white/80 hover:bg-white/10 [--color-focus:var(--color-primary-on-dark)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          Exit
        </button>
      </div>
    </header>
  );
}

/** HH:mm:ss in Singapore time, ticking once a second. */
function useSgClock(): string {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(id);
  }, []);

  // polish-allow:date Kiosk clock has its own live time display.
  return now.toLocaleTimeString('en-SG', {
    timeZone: 'Asia/Singapore',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
