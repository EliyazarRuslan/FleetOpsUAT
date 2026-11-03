'use client';

import { cn } from '@/lib/utils';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedTabsProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name of the tab list. */
  label: string;
}

/**
 * The one mobile segmented control (Active / Completed on Jobs and
 * Recovery). 48px targets; the selected segment is white on the muted track
 * with charcoal text, so selection never relies on gold alone.
 */
export default function SegmentedTabs<T extends string>({ options, value, onChange, label }: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-1"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'interactive min-h-12 flex-1 rounded-md px-3 text-mobile-support font-semibold transition-colors motion-reduce:transition-none',
              active
                ? 'border border-[var(--color-warm-border)] bg-white text-charcoal shadow-[var(--shadow-card)]'
                : 'text-neutral-600 hover:text-charcoal',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
