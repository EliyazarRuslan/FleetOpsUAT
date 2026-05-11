'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface SkeletonRowProps {
  cols: number;
  /** Optional per-column width hint classes (e.g. ['w-24','flex-1','w-20']). */
  colWidths?: Array<string | undefined>;
  className?: string;
  /**
   * Render mode. Defaults to `'tr'` so existing callers inside `<table>` keep working.
   * Use `'div'` when dropping into any non-table layout to avoid browser-malformed
   * `<tr>` outside `<table>`.
   */
  as?: 'tr' | 'div';
  /**
   * @deprecated Use `as` instead. Kept for back-compat: when explicitly `false`,
   * behaves like `as='div'`. When unset, `as` wins.
   */
  asTableRow?: boolean;
}

/**
 * Shimmer placeholder for a table row. Uses the global `.skeleton` class
 * from globals.css for a consistent wave animation.
 *
 * When `as='div'` (or legacy `asTableRow={false}`), renders a flex row you can
 * drop into any list without breaking HTML semantics.
 */
export default function SkeletonRow({
  cols,
  colWidths,
  className,
  as,
  asTableRow,
}: SkeletonRowProps) {
  const cells = Array.from({ length: cols });
  // Resolve final mode: explicit `as` wins; otherwise honor legacy `asTableRow`;
  // otherwise default to `'tr'` to preserve existing in-table callers.
  const mode: 'tr' | 'div' = as ?? (asTableRow === false ? 'div' : 'tr');

  if (mode === 'tr') {
    return (
      <tr aria-hidden role="presentation" className={cn('border-b border-neutral-50 last:border-b-0', className)}>
        {cells.map((_, i) => {
          const width = colWidths?.[i] ?? (i === 0 ? 'w-24' : i === cols - 1 ? 'w-16' : 'w-full max-w-[12rem]');
          return (
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key
            // Skeleton placeholder cells in a fixed-column row — positions never reorder.
            <td key={i} className="px-4 py-3" role="presentation">
              <div className={cn('skeleton h-3.5', width)} />
            </td>
          );
        })}
      </tr>
    );
  }

  return (
    <div
      aria-hidden
      role="presentation"
      className={cn('flex items-center gap-4 px-4 py-3 border-b border-neutral-50 last:border-b-0', className)}
    >
      {cells.map((_, i) => {
        const width = colWidths?.[i] ?? (i === 0 ? 'w-24' : i === cols - 1 ? 'w-16' : 'flex-1');
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key
        // Skeleton placeholder cells in a fixed-column row — positions never reorder.
        return <div key={i} className={cn('skeleton h-3.5', width)} />;
      })}
    </div>
  );
}
