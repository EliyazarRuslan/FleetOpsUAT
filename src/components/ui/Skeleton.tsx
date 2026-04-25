'use client';

import { cn } from '@/lib/utils';

interface SkeletonProps {
  className?: string;
}

/**
 * Animated placeholder block using CSS background-position animation.
 * Uses the `.skeleton` class from globals.css for consistent animation.
 * Radius matches the card/input radius system (16px default, configurable via className).
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden
      className={cn('skeleton', className)}
    />
  );
}

/* ---------- Compound skeletons ---------- */

interface TableSkeletonProps {
  rows?: number;
  cols?: number;
}

export function TableSkeleton({ rows = 8, cols = 5 }: TableSkeletonProps) {
  return (
    <div className="divide-y divide-neutral-100" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3">
          {Array.from({ length: cols }).map((__, j) => (
            <Skeleton
              key={j}
              className={cn('h-4', j === 0 ? 'w-24' : j === 1 ? 'flex-1' : 'w-20')}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

interface CardSkeletonProps {
  count?: number;
}

export function CardSkeleton({ count = 4 }: CardSkeletonProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card p-4 sm:p-5 space-y-3">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-8 w-16" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonCard() {
  return (
    <div className="card p-5 space-y-3">
      <Skeleton className="h-2.5 w-20" />
      <Skeleton className="h-7 w-14" />
      <Skeleton className="h-2.5 w-28" />
    </div>
  );
}

export function SkeletonTable({ rows = 5, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="card overflow-hidden" role="status" aria-busy="true" aria-label="Loading">
      <div className="p-5 border-b border-neutral-100">
        <Skeleton className="h-4 w-40" />
      </div>
      {/* Table is decorative — assistive tech should ignore the rows/cells so they
          aren't announced as real data while the request is still in-flight. */}
      <table className="w-full" aria-hidden role="presentation">
        <thead>
          <tr className="border-b border-neutral-100">
            {Array.from({ length: cols }).map((_, i) => (
              <th key={i} className="px-5 py-3"><Skeleton className="h-2.5 w-16" /></th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }).map((_, r) => (
            <tr key={r} className="border-b border-neutral-50">
              {Array.from({ length: cols }).map((_, c) => (
                <td key={c} className="px-5 py-3"><Skeleton className="h-3 w-20" /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SkeletonChart() {
  return (
    <div className="card p-5">
      <Skeleton className="h-3.5 w-36 mb-5" />
      <Skeleton className="h-60 w-full rounded-xl" />
    </div>
  );
}
