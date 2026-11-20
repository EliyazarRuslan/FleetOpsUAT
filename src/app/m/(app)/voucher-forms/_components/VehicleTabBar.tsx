'use client';

import type { KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import type { VoucherTab } from './voucherTabs';

interface VehicleTabBarProps {
  tabs: readonly VoucherTab[];
  value: string;
  onChange: (key: string) => void;
  /** Signed stages of a tab, out of its stages that take a signature. */
  progressFor: (tab: VoucherTab) => { signed: number; total: number };
}

function progressWord(p: { signed: number; total: number }): string {
  if (p.total === 0) return '';
  return p.signed === p.total ? 'All signed' : `${p.signed} of ${p.total} signed`;
}

/**
 * One tab per vehicle of an exchange ("Form 1 · Customer vehicle"): the
 * selected one is the charcoal band, so selection never relies on gold alone.
 * Arrow keys move between tabs, as a tab list should.
 */
export default function VehicleTabBar({ tabs, value, onChange, progressFor }: VehicleTabBarProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const at = tabs.findIndex((tab) => tab.key === value);
    const next = tabs[(at + step + tabs.length) % tabs.length];
    onChange(next.key);
    event.currentTarget.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Vehicle"
      onKeyDown={onKeyDown}
      className="flex gap-1 rounded-lg border border-[var(--color-warm-border)] bg-white p-1 shadow-[var(--shadow-card)]"
    >
      {tabs.map((tab) => {
        const active = tab.key === value;
        const progress = progressWord(progressFor(tab));
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            data-tab={tab.key}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.key)}
            className={cn(
              'interactive flex min-h-16 flex-1 flex-col items-center justify-center rounded-md px-2 py-2 text-center transition-colors motion-reduce:transition-none',
              active ? 'bg-[var(--color-charcoal)]' : 'hover:bg-[var(--color-muted-bg)]',
            )}
          >
            {tab.eyebrow && (
              <span className={cn('text-mobile-label font-semibold uppercase tracking-label', active ? 'text-[var(--color-primary)]' : 'text-neutral-600')}>
                {tab.eyebrow}
              </span>
            )}
            <span className={cn('text-mobile-support font-bold leading-tight', active ? 'text-white' : 'text-[var(--color-charcoal)]')}>
              {tab.label}
            </span>
            {progress && (
              <span className={cn('text-mobile-label tabular-nums', active ? 'text-white/80' : 'text-neutral-600')}>{progress}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
