'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { THEMES, type ThemeId } from '@/lib/theme/recipes';

const MOVES: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 };

/** Look list with roving tabindex; Enter/Space select via native button click. */
export function LookTiles({ value, onChange }: { value: ThemeId; onChange: (id: ThemeId) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = Math.max(0, THEMES.findIndex((p) => p.id === value));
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
    const next = (index + delta + THEMES.length) % THEMES.length;
    setFocusIndex(next);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="Look" className="grid gap-1">
      {THEMES.map(({ id, label }, index) => {
        const checked = id === value;
        return (
          <button
            key={id}
            ref={(el) => { refs.current[index] = el; }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={index === focusIndex ? 0 : -1}
            onClick={() => onChange(id)}
            onFocus={() => setFocusIndex(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className="dashboard-touch rounded-sm px-3 py-2 text-left text-xs hover:bg-muted-bg aria-checked:bg-primary-50 aria-checked:font-semibold"
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
