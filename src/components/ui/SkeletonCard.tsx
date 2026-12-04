'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface SkeletonCardProps {
  className?: string;
  /** Number of secondary lines under the title. Default 2. */
  lines?: number;
}

/**
 * Shimmer placeholder for a mobile card surface. Mirrors the rhythm of a
 * `ResponsiveTable` mobile card: a title row with trailing chip, then a
 * few metadata lines.
 */
export default function SkeletonCard({ className, lines = 2 }: SkeletonCardProps) {
  return (
    <div
      aria-hidden
      role="presentation"
      className={cn(
        'skeleton-card rounded-xl border border-neutral-200 bg-surface-raised p-4 space-y-3',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="skeleton h-4 w-3/5" />
          <div className="skeleton h-3 w-1/3" />
        </div>
        <div className="skeleton h-5 w-10 shrink-0 rounded-md" />
      </div>
      <div className="space-y-2 pt-1">
        {Array.from({ length: lines }).map((_, i) => (
          <div key={i} className={cn('skeleton h-3', i % 2 === 0 ? 'w-4/5' : 'w-2/3')} />
        ))}
      </div>
    </div>
  );
}
