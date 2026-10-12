import { cn } from '@/lib/utils';
import { Skeleton } from './Skeleton';

const ROW_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'];

/**
 * Loading placeholder for a list or table body inside an existing card:
 * `rows` shimmer lines with a screen-reader "Loading {label}". Use while a
 * query is pending so the page never flashes "0 vehicles" or an empty state.
 * For a whole table with its own card use `SkeletonTable`; for stat tiles,
 * `CardSkeleton`.
 */
export default function SkeletonList({ rows = 5, label, className }: { rows?: number; label: string; className?: string }) {
  return (
    <output aria-busy="true" className={cn('block divide-y divide-neutral-100', className)}>
      {ROW_KEYS.slice(0, Math.min(rows, ROW_KEYS.length)).map((key) => (
        <div key={key} className="flex items-center gap-4 px-4 py-3">
          <Skeleton className="h-3 w-24 rounded" />
          <Skeleton className="h-3 flex-1 rounded" />
          <Skeleton className="h-3 w-16 rounded" />
        </div>
      ))}
      <span className="sr-only">Loading {label}</span>
    </output>
  );
}
