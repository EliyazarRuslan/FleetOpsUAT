'use client';

import { useRef } from 'react';
import { LINE_TYPES, LINE_TYPE_LABELS, type LineType } from '@/lib/vendorPortal/totals';

interface TypeSegmentedProps {
  value: LineType;
  onChange: (value: LineType) => void;
  /** e.g. "Line 2 type" */
  label: string;
}

const NEXT_KEYS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Part / Labour / Service / Other as an ARIA radiogroup with roving tabindex. */
export default function TypeSegmented({ value, onChange, label }: TypeSegmentedProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let to: number | null = null;
    if (e.key in NEXT_KEYS) to = (index + NEXT_KEYS[e.key] + LINE_TYPES.length) % LINE_TYPES.length;
    if (e.key === 'Home') to = 0;
    if (e.key === 'End') to = LINE_TYPES.length - 1;
    if (to === null) return;
    e.preventDefault();
    onChange(LINE_TYPES[to]);
    refs.current[to]?.focus();
  }

  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-neutral-500 bg-muted-bg p-0.5 @5xl:flex @5xl:w-full">
      {LINE_TYPES.map((t, i) => {
        const checked = t === value;
        return (
          <button
            key={t}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(t)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={
              'h-9 rounded-sm px-2.5 text-mobile-label @5xl:flex-1 font-semibold uppercase tracking-label transition-colors duration-150 sm:px-3 ' +
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-charcoal ' +
              (checked
                ? 'bg-charcoal text-cream'
                : 'text-neutral-600 hover:bg-command-hover-bg hover:text-charcoal active:bg-command-active-bg')
            }
          >
            {LINE_TYPE_LABELS[t]}
          </button>
        );
      })}
    </div>
  );
}
