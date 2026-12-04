'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { sectionAnchorId } from './sectionAnchorId';

export interface RecordSectionProps {
  title: string;
  /** History / Repl. History buttons, the Keys "Missing" toggle… */
  headerAction?: ReactNode;
  /**
   * Set the `sectionAnchorId(title)` id for in-page links. Off by default:
   * inline row expansions render desktop and mobile copies at once, so a
   * fixed id would be duplicated.
   */
  anchor?: boolean;
  /**
   * Flat look for sections that sit in portaled drawers/dialogs (outside the flat
   * page root, so flat CSS cannot reach them): a bottom rule instead of a card.
   * Omitted = the classic card, unchanged.
   */
  flat?: boolean;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

/**
 * Record card (design system v2): white card with the soft card shadow, a
 * 16/24 semibold sentence-case title over a hairline rule — the card Fleet
 * and Command Center hand-rolled — as a `<section>` labelled by its heading.
 */
export default function RecordSection({ title, headerAction, anchor = false, flat = false, className, bodyClassName, children }: RecordSectionProps) {
  const headingId = useId();
  return (
    <section
      id={anchor ? sectionAnchorId(title) : undefined}
      aria-labelledby={headingId}
      className={cn(
        'record-section min-w-0 scroll-mt-20',
        flat
          ? 'border-b border-[var(--color-warm-border)]'
          : 'overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-surface-raised shadow-[var(--shadow-card)]',
        className,
      )}
    >
      <div className={cn('record-section-head flex min-h-12 flex-wrap items-center justify-between gap-2 py-2', flat ? 'px-0' : 'border-b border-[var(--color-warm-border)] px-4')}>
        <h4 id={headingId} className="section-title">{title}</h4>
        {headerAction}
      </div>
      <div className={cn(flat ? 'py-4' : 'p-4', bodyClassName)}>{children}</div>
    </section>
  );
}
