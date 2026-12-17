'use client';

import { fmtInt } from '@/lib/format/number';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  /** Must match the page's sidebar label. */
  title: string;
  /** Optional total shown beside the title, including zero. */
  count?: number;
  /** Short description under the title. */
  description?: React.ReactNode;
  /** Right-aligned page actions (primary action last). */
  actions?: React.ReactNode;
  className?: string;
}

/**
 * The one page header: 22px semibold title, optional description,
 * right-aligned actions. No eyebrow/kicker and no logo badge — the sidebar
 * already says where you are.
 */
export default function PageHeader({ title, count, description, actions, className }: PageHeaderProps) {
  return (
    <header className={cn('signature-page-header flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between', className)}>
      <div className="min-w-0 sm:flex-[1_1_14rem]">
        <h1 className="page-title break-words">
          {title}
          {count != null && (
            <span className="whitespace-nowrap text-base font-medium tabular-nums text-neutral-500"> · {fmtInt(count)}</span>
          )}
        </h1>
        {description && <p className="mt-0.5 break-words text-sm text-neutral-500">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2 empty:hidden sm:ml-auto">{actions}</div>}
    </header>
  );
}
