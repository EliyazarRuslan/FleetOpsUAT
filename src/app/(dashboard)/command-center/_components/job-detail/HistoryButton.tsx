'use client';

import type { ReactNode } from 'react';

const ICONS = {
  clock: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z',
  cycle: 'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99',
} as const;

interface HistoryButtonProps {
  onClick: () => void;
  title: string;
  ariaLabel: string;
  icon: keyof typeof ICONS;
  children: ReactNode;
}

/** Quiet section-header button (History / Replacement history) — related-record navigation. */
export function HistoryButton({ onClick, title, ariaLabel, icon, children }: HistoryButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={ariaLabel}
      // flat-allow: button
      className="interactive touch-hit inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--color-control-border)] bg-surface-raised px-2.5 text-sm font-medium text-ink hover:bg-[var(--color-muted-bg)]"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d={ICONS[icon]} />
      </svg>
      {children}
    </button>
  );
}
