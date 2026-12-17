'use client';

import { cn } from '@/lib/utils';

interface EmptyStateProps {
  role?: 'status' | 'alert';
  icon?: React.ReactNode;
  tone?: 'neutral' | 'success' | 'error';
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Drop the `.card` surface — for use inside a panel that already draws one. */
  bare?: boolean;
  /**
   * One line: icon, text, optional action. Use for an empty section on a page
   * with several sections, or an empty table/chart inside a card.
   */
  compact?: boolean;
  className?: string;
}

const TONE_ICON: Record<NonNullable<EmptyStateProps['tone']>, string> = {
  neutral: 'bg-neutral-100 text-neutral-500',
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  error: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
};

function InboxIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
    </svg>
  );
}

function CompactEmpty({ role = 'status', icon, tone = 'neutral', title, description, action, bare, className }: EmptyStateProps) {
  return (
    <div role={role} className={cn('empty-state', !bare && 'card', 'flex items-center gap-3 px-4 py-3 text-sm', className)}>
      <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full [&>svg]:size-4', TONE_ICON[tone])}>
        {icon ?? <InboxIcon className="size-4" />}
      </span>
      <p className="min-w-0 flex-1 text-pretty text-neutral-600">
        <span className="font-medium text-ink">{title}</span>
        {description && <span className="text-neutral-500"> · {description}</span>}
      </p>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** The one empty state. Never leave a table, chart or section blank. */
export default function EmptyState(props: EmptyStateProps) {
  if (props.compact) return <CompactEmpty {...props} />;
  const { role = 'status', icon, tone = 'neutral', title, description, action, bare = false, className } = props;
  return (
    <div role={role} className={cn('empty-state', !bare && 'card', 'flex flex-col items-center justify-center gap-3 px-6 py-8 text-center', className)}>
      <div className={cn('flex size-10 items-center justify-center rounded-full', TONE_ICON[tone])}>
        {icon ?? <InboxIcon className="size-5" />}
      </div>
      <div>
        <p className="text-base font-semibold text-ink">{title}</p>
        {description && <p className="mt-1 text-sm text-neutral-500">{description}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
