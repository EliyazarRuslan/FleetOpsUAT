'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { PALETTES, type PaletteId } from '@/lib/theme/palettes';

const COLS = 4;
const MOVES: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS };

/** 4×3 radio grid with roving tabindex; Enter/Space select via native button click. */
export function PaletteGrid({ value, onChange }: { value: PaletteId; onChange: (id: PaletteId) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = Math.max(0, PALETTES.findIndex((p) => p.id === value));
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
    const next = (index + delta + PALETTES.length) % PALETTES.length;
    setFocusIndex(next);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="Palette" className="grid grid-cols-4 gap-2">
      {PALETTES.map((palette, index) => {
        const checked = palette.id === value;
        return (
          <button
            key={palette.id}
            ref={(el) => { refs.current[index] = el; }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={palette.name}
            tabIndex={index === focusIndex ? 0 : -1}
            onClick={() => onChange(palette.id)}
            onFocus={() => setFocusIndex(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className="dashboard-touch group flex flex-col items-center gap-1 rounded-sm p-1 hover:bg-muted-bg"
          >
            <span
              aria-hidden="true"
              data-swatch={palette.id}
              className="palette-swatch h-10 w-full rounded-sm border border-warm-border group-aria-checked:ring-2 group-aria-checked:ring-ink group-aria-checked:ring-offset-2"
            />
            <span aria-hidden="true" className="text-3xs leading-tight text-neutral-600 group-aria-checked:font-semibold group-aria-checked:text-ink">
              {palette.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
