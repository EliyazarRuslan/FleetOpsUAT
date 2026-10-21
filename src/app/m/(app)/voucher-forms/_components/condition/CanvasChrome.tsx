'use client';

import { cn } from '@/lib/utils';
import { MAX_SCALE, MIN_SCALE } from './viewport';
import { PIN_TONE_CLASS, type PinTone } from './markModel';

interface ZoomControlsProps {
  scale: number;
  onZoom: (factor: number) => void;
  onReset: () => void;
}

const ZOOM_STEP = 1.5;

/** − / + and "Reset zoom" floating on the drawing board (pinch does the same on a phone). */
export function ZoomControls({ scale, onZoom, onReset }: ZoomControlsProps) {
  const zoomed = scale > MIN_SCALE + 0.01;
  const btn =
    'interactive flex size-11 items-center justify-center text-charcoal disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className="pointer-events-none absolute bottom-2 right-2 z-30 flex items-center gap-2">
      {zoomed && (
        <button
          type="button"
          onClick={onReset}
          className="interactive pointer-events-auto h-11 rounded-full border border-[var(--color-warm-border)] bg-white/95 px-3 text-mobile-label font-semibold text-charcoal shadow-[var(--shadow-raised)]"
        >
          Reset zoom
          <span className="ml-1 font-mono tabular-nums text-neutral-500">{scale.toFixed(1)}×</span>
        </button>
      )}
      <div className="pointer-events-auto flex items-center overflow-hidden rounded-full border border-[var(--color-warm-border)] bg-white/95 shadow-[var(--shadow-raised)]">
        <button type="button" aria-label="Zoom out" className={btn} disabled={!zoomed} onClick={() => onZoom(1 / ZOOM_STEP)}>
          <Glyph d="M5 12h14" />
        </button>
        <span aria-hidden className="my-2 w-px self-stretch bg-[var(--color-warm-border)]" />
        <button type="button" aria-label="Zoom in" className={btn} disabled={scale >= MAX_SCALE} onClick={() => onZoom(ZOOM_STEP)}>
          <Glyph d="M12 5v14M5 12h14" />
        </button>
      </div>
    </div>
  );
}

function Glyph({ d }: { d: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round">
      <path d={d} />
    </svg>
  );
}

const LEGEND: readonly { tone: PinTone; label: string }[] = [
  { tone: 'minor', label: 'New · Minor' },
  { tone: 'major', label: 'New · Major' },
  { tone: 'existing', label: 'Already there' },
  { tone: 'resolved', label: 'Repaired' },
];

/** Key to the pin colours, printed like a drawing's legend block. */
export function PinLegend({ showBaseline }: { showBaseline: boolean }) {
  const items = showBaseline ? LEGEND : LEGEND.slice(0, 2);
  return (
    <ul aria-label="Pin colours" className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((item) => (
        <li key={item.tone} className="flex items-center gap-1.5 text-mobile-label text-neutral-600">
          <span aria-hidden className={cn('size-3 rounded-full border-2', PIN_TONE_CLASS[item.tone])} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * The no-tap way in: drops a pin in the middle of the current view (and opens
 * its sheet); the arrow keys then move the focused pin into place.
 */
export function AddMarkButton({ view, onAdd }: { view: string; onAdd: () => void }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className="interactive flex min-h-11 items-center justify-center gap-2 self-start rounded-full border border-dashed border-[var(--color-neutral-400)] bg-white px-4 text-mobile-support font-semibold text-charcoal"
    >
      <Glyph d="M12 5v14M5 12h14" />
      Add mark on {view} view
    </button>
  );
}
