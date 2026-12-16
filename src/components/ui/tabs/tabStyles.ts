import type { TabItem } from './types';

export const TAB_BASE =
  'flat-tab interactive dashboard-touch inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
export const TAB_ACTIVE = 'bg-surface-raised text-ink shadow-sm';
export const TAB_IDLE = 'text-neutral-500 hover:bg-surface-raised/60 hover:text-ink';
export const TAB_TRACK = 'flat-tab-track rounded-lg bg-neutral-100 p-1';

export const COUNT_TONE: Record<NonNullable<TabItem['countTone']>, string> = {
  neutral: 'bg-neutral-200 text-neutral-600',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
};
