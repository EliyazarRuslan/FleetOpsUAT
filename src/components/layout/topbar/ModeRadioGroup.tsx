'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import type { ThemeMode } from '@/lib/theme/theme';

const MODES: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const MOVES: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Segmented Light/Dark/System radio group with roving tabindex (like PaletteGrid). */
export function ModeRadioGroup({ value, onChange }: { value: ThemeMode; onChange: (mode: ThemeMode) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = Math.max(0, MODES.findIndex((m) => m.id === value));
  const [focusIndex, setFocusIndex] = useState(selected);
  const [prevSelected, setPrevSelected] = useState(selected);
  if (prevSelected !== selected) {
    setPrevSelected(selected);
    setFocusIndex(selected);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta = MOVES[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const next = (index + delta + MODES.length) % MODES.length;
    setFocusIndex(next);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="Mode" className="mt-1.5 flex overflow-hidden rounded-md border border-warm-border text-xs">
      {MODES.map((mode, index) => (
        <button
          key={mode.id}
          ref={(el) => { refs.current[index] = el; }}
          type="button"
          role="radio"
          aria-checked={mode.id === value}
          tabIndex={index === focusIndex ? 0 : -1}
          onClick={() => onChange(mode.id)}
          onFocus={() => setFocusIndex(index)}
          onKeyDown={(event) => onKeyDown(event, index)}
          className="dashboard-touch flex-1 py-1.5 text-center hover:bg-muted-bg aria-checked:bg-[var(--color-primary-50)] aria-checked:font-semibold"
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}
