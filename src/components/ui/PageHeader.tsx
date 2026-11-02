'use client';

import { cn } from '@/lib/utils';

interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * Page header — aligned with GBCR Industrial-Luxury design system.
 *
 * Typography follows DESIGN.md §4 (strict 3-tier scale):
 *   - Eyebrow  : text-2xs uppercase tracking-[0.08em] text-neutral-500 (caption tier)
 *   - Title    : text-2xl font-bold text-charcoal                        (page-title tier)
 *   - Desc     : text-sm text-neutral-600                                 (body tier)
 * Spacing per §5: label→title = mt-1, title→desc = mt-1.
 */
export default function PageHeader({ eyebrow, title, description, actions, className }: PageHeaderProps) {
  return (
    <div className={cn('signature-page-header flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0">
        {eyebrow && (
          <p className="signature-eyebrow text-2xs font-semibold uppercase tracking-[0.08em] text-neutral-500">
            {eyebrow}
          </p>
        )}
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-charcoal">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-neutral-600">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
