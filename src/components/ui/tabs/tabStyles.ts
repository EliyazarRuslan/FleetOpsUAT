import type { TabItem } from './types';

export const TAB_BASE =
  'interactive inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';
export const TAB_ACTIVE = 'bg-white text-charcoal shadow-sm';
export const TAB_IDLE = 'text-neutral-500 hover:bg-white/60 hover:text-charcoal';
export const TAB_TRACK = 'rounded-xl bg-neutral-100 p-1';

export const COUNT_TONE: Record<NonNullable<TabItem['countTone']>, string> = {
  neutral: 'bg-neutral-200 text-neutral-600',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
};
