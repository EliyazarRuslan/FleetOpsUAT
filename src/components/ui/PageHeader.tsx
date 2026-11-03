'use client';

import { cn } from '@/lib/utils';

interface PageHeaderProps {
  /** Must match the page's sidebar label. */
  title: string;
  /** Optional one-line description under the title. */
  description?: React.ReactNode;
  /** Right-aligned page actions (primary action last). */
  actions?: React.ReactNode;
  className?: string;
}

/**
 * The one page header: 24px semibold title, optional one-line description,
 * right-aligned actions. No eyebrow/kicker and no logo badge — the sidebar
 * already says where you are.
 */
export default function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <header className={cn('signature-page-header flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="min-w-0">
        <h1 className="page-title truncate">{title}</h1>
        {description && <p className="mt-0.5 truncate text-base text-neutral-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
