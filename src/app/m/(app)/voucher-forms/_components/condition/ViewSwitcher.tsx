'use client';

import { useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import { DIAGRAM_VIEWS, type DiagramView } from '@/lib/vehicleCondition/types';
import { VIEW_LABEL } from './markModel';

interface ViewSwitcherProps {
  value: DiagramView;
  counts: Readonly<Record<DiagramView, number>>;
  onChange: (view: DiagramView) => void;
  /** id of the panel the tabs control (the canvas). */
  panelId: string;
}

/**
 * Top / Front / Rear / Left / Right / Interior. A tablist with roving focus
 * (← → Home End); each tab carries how many marks sit on that view so the CCR
 * sees where damage is without flipping through every view.
 */
export default function ViewSwitcher({ value, counts, onChange, panelId }: ViewSwitcherProps) {
  const refs = useRef<Partial<Record<DiagramView, HTMLButtonElement | null>>>({});

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = DIAGRAM_VIEWS.indexOf(value);
    const last = DIAGRAM_VIEWS.length - 1;
    const step: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: last };
    if (!(e.key in step)) return;
    e.preventDefault();
    const next = DIAGRAM_VIEWS[(step[e.key] + DIAGRAM_VIEWS.length) % DIAGRAM_VIEWS.length];
    onChange(next);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Diagram view"
      onKeyDown={onKeyDown}
      className="grid grid-cols-6 gap-0.5 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-1"
    >
      {DIAGRAM_VIEWS.map((view) => {
        const active = view === value;
        const n = counts[view];
        return (
          <button
            key={view}
            ref={(el) => {
              refs.current[view] = el;
            }}
            type="button"
            role="tab"
            id={`${panelId}-tab-${view}`}
            aria-selected={active}
            aria-controls={panelId}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(view)}
            className={cn(
              'interactive relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-0.5 text-3xs font-semibold min-[360px]:text-mobile-label transition-colors motion-reduce:transition-none',
              active
                ? 'border border-[var(--color-warm-border)] bg-white text-charcoal shadow-[var(--shadow-card)]'
                : 'text-neutral-600 hover:text-charcoal',
            )}
          >
            <span className="max-w-full truncate tracking-tight">{VIEW_LABEL[view]}</span>
            <span
              className={cn(
                'min-w-5 rounded-full px-1 font-mono text-3xs leading-4 tabular-nums',
                n === 0 && 'text-neutral-400',
                n > 0 && active && 'bg-charcoal text-white',
                n > 0 && !active && 'bg-[var(--color-warm-border)] text-charcoal',
              )}
            >
              {n}
              <span className="sr-only">{n === 1 ? ' mark' : ' marks'}</span>
            </span>
            {active && <span aria-hidden className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-[var(--color-primary)]" />}
          </button>
        );
      })}
    </div>
  );
}
