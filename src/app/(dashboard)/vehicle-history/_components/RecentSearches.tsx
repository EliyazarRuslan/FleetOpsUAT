'use client';

import { useSyncExternalStore } from 'react';
import { getRecentServerSnapshot, getRecentSnapshot, subscribeRecent } from '../_lib/recentSearches';

/** The last few plates searched in this browser, as chips. Hidden when none. */
export default function RecentSearches({ onSelect }: { onSelect: (vehicleNumber: string) => void }) {
  const plates = useSyncExternalStore(subscribeRecent, getRecentSnapshot, getRecentServerSnapshot);
  if (plates.length === 0) return null;

  return (
    <section aria-labelledby="recent-searches" className="flat-band flex flex-wrap items-center gap-2">
      <h2 id="recent-searches" className="text-sm font-medium text-neutral-500">Recent searches</h2>
      <ul className="flex flex-wrap gap-2">
        {plates.map((plate) => (
          <li key={plate}>
            <button
              type="button"
              onClick={() => onSelect(plate)}
              // flat-allow: recent-plate chip keeps its frame
              className="interactive touch-hit inline-flex h-8 items-center whitespace-nowrap rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm font-medium tabular-nums text-ink hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)]"
            >
              {plate}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
