'use client';

import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon?: React.ReactNode;
  tone?: 'neutral' | 'success' | 'error';
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Drop the `.card` surface — for use inside a panel that already draws one. */
  bare?: boolean;
  className?: string;
}

const TONE_ICON_BG: Record<string, string> = {
  neutral: 'bg-neutral-100 text-neutral-400',
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  error: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
};

const DEFAULT_ICON = (
  <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
  </svg>
);

/** Standard empty state — icon, title, description, optional action */
export default function EmptyState({ icon, tone = 'neutral', title, description, action, bare = false, className }: EmptyStateProps) {
  return (
    <div className={cn(!bare && 'card', 'flex flex-col items-center justify-center gap-3 px-6 py-10 text-center', className)}>
      <div className={cn('flex size-12 items-center justify-center rounded-full', TONE_ICON_BG[tone])}>
        {icon ?? DEFAULT_ICON}
      </div>
      <div>
        <p className="text-base font-semibold text-ink">{title}</p>
        {description && <p className="mt-1 text-sm text-neutral-500">{description}</p>}
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
