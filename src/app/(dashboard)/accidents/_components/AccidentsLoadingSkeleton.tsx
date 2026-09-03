'use client';

import { Skeleton } from '@/components/ui/Skeleton';

// Column shapes for the placeholder rows — one entry per <Skeleton>, in order.
const DESKTOP_CELLS = ['h-4 w-24 rounded', 'h-4 w-40 rounded', 'h-4 w-20 rounded', 'h-4 flex-1 rounded'];
const MOBILE_CELLS = ['h-4 w-28 rounded', 'h-3 w-44 rounded'];
const DESKTOP_ROWS = 8;
const MOBILE_ROWS = 5;

export default function AccidentsLoadingSkeleton() {
  return (
    <output aria-busy className="card block overflow-hidden">
      <div className="hidden space-y-3 p-4 md:block">
        {Array.from({ length: DESKTOP_ROWS }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            {DESKTOP_CELLS.map((cls) => (
              <Skeleton key={cls} className={cls} />
            ))}
          </div>
        ))}
      </div>
      <div className="space-y-3 p-4 md:hidden">
        {Array.from({ length: MOBILE_ROWS }).map((_, i) => (
          <div key={i} className="space-y-2">
            {MOBILE_CELLS.map((cls) => (
              <Skeleton key={cls} className={cls} />
            ))}
          </div>
        ))}
      </div>
    </output>
  );
}
