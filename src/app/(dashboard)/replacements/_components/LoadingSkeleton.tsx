import { Skeleton } from '@/components/ui/Skeleton';

/** Skeleton for the vehicles list — used across mobile/table viewports. */
export default function LoadingSkeleton() {
  return (
    <output className="block" aria-busy="true" aria-label="Loading replacements">
      {/* Desktop skeleton */}
      <div className="hidden md:block p-4 space-y-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-4 w-20 rounded" />
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-4 flex-1 rounded" />
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-4 w-12 rounded" />
            <Skeleton className="h-4 w-24 rounded" />
          </div>
        ))}
      </div>
      {/* Mobile skeleton */}
      <div className="md:hidden divide-y divide-neutral-100">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="p-4 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-4 w-24 rounded" />
              <Skeleton className="h-4 w-20 rounded" />
            </div>
            <Skeleton className="h-3 w-40 rounded" />
            <Skeleton className="h-3 w-28 rounded" />
            <Skeleton className="h-9 w-full rounded-xl mt-2" />
          </div>
        ))}
      </div>
    </output>
  );
}
