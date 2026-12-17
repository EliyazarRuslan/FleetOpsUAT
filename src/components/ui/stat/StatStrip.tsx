'use client';

import { cn } from '@/lib/utils';
import StatCard, { type StatCardProps } from '../StatCard';
import { isZeroValue } from './statValue';

export type StatStripItem = StatCardProps & { label: string; key?: string };

interface StatStripProps {
  items: StatStripItem[];
  loading?: boolean;
  /** Hide the whole strip when every value is zero. Default true. */
  hideWhenAllZero?: boolean;
  className?: string;
}

/**
 * A row of KPI cards that wraps to fit. Hidden when every value is zero —
 * a strip of zeros is noise, not information.
 */
export default function StatStrip({ items, loading = false, hideWhenAllZero = true, className }: StatStripProps) {
  const busy = loading || items.some(item => item.loading);
  if (!busy && hideWhenAllZero && items.every(({ money, value = '—' }) =>
    money === undefined ? isZeroValue(value) : money === 0
  )) return null;
  return (
    <>
      <div aria-busy={busy || undefined} className={cn('signature-stats grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3', className)}>
        {items.map(({ key, ...card }) => (
          <StatCard key={key ?? card.label} {...card} loading={loading || card.loading} announceLoading={false} />
        ))}
      </div>
      {/* Outside the busy grid so the announcement is immediate and the last tile stays :last-child. */}
      {busy && <span className="sr-only" role="status">Loading</span>}
    </>
  );
}
