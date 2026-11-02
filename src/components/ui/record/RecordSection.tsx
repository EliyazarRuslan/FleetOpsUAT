'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Deterministic anchor id from a section title: "Vehicle & Notes" → "section-vehicle-notes". */
export const sectionAnchorId = (title: string): string =>
  `section-${title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')}`;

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
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}

/**
 * Bordered record section with a quiet header band — the card Fleet and
 * Command Center hand-rolled — as a `<section>` labelled by its heading.
 */
export default function RecordSection({ title, headerAction, anchor = false, className, bodyClassName, children }: RecordSectionProps) {
  const headingId = useId();
  return (
    <section
      id={anchor ? sectionAnchorId(title) : undefined}
      aria-labelledby={headingId}
      className={cn('min-w-0 scroll-mt-20 overflow-hidden rounded-lg border border-neutral-200', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-50 px-4 py-2">
        <h4 id={headingId} className="text-xs font-semibold text-ink">{title}</h4>
        {headerAction}
      </div>
      <div className={cn('px-4 py-3', bodyClassName)}>{children}</div>
    </section>
  );
}
