'use client';

import { useState } from 'react';
import Select from '@/components/ui/Select';
import { statusDisplay } from '@/components/vehicle-availability/statusVocabulary';
import type { CoverLoad } from '@/lib/replacementChain';

const RELEASE_STATUSES = ['Available', 'Workshop', 'Pending QC'] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

interface Props {
  load: CoverLoad;
  onRelease: (root: string, releasedStatus: ReleaseStatus) => void;
  canRelease?: boolean;
  /** Root currently being released, for the button label. */
  releasing?: string | null;
}

/**
 * Every contract vehicle a cover is currently out for, each with its own
 * Release. Releasing the last one frees the cover, so the status it returns
 * to is asked for up front.
 */
export default function OpenCoversList({ load, onRelease, canRelease = true, releasing = null }: Props) {
  const [status, setStatus] = useState<ReleaseStatus>('Available');
  const isLast = load.roots.length === 1;
  return (
    <div className="mt-3 rounded-lg border border-[var(--color-warm-border)] bg-neutral-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="label-section text-neutral-400">Currently covering</span>
        <span className="flex items-center gap-1.5 text-xs text-neutral-600">
          <span aria-hidden>{isLast ? `Releasing frees ${load.coveringVehicle} — goes to` : 'On last release, goes to'}</span>
          <span className="w-36">
            <Select
              aria-label={isLast ? `Releasing frees ${load.coveringVehicle} — goes to` : 'On last release, goes to'}
              selectSize="compact"
              value={status}
              options={RELEASE_STATUSES.map((s) => ({ value: s, label: statusDisplay(s) }))}
              onChange={(e) => setStatus(e.target.value as ReleaseStatus)}
            />
          </span>
        </span>
      </div>
      <ul className="mt-2 divide-y divide-neutral-200">
        {load.roots.map((r) => (
          <li key={r.eventId} className="flex items-center justify-between gap-3 py-1.5">
            <span className="flex items-baseline gap-2 text-xs">
              <span className="font-semibold tabular-nums text-charcoal">{r.rootVehicle}</span>
              {r.days != null && <span className="text-neutral-500">{r.days}d</span>}
            </span>
            <button
              type="button"
              disabled={!canRelease || releasing != null}
              onClick={() => onRelease(r.rootVehicle, status)}
              className="interactive rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-semibold text-charcoal hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {releasing === r.rootVehicle ? 'Releasing…' : 'Release'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
