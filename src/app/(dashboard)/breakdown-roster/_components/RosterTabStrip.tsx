'use client';

import { ROSTER_TABS, type RosterTab } from '../_lib/rosterUrl';

interface Props {
  tab: RosterTab;
  onChange: (next: RosterTab) => void;
}

/** Segmented tab strip — same shell as the Vehicle Availability module. */
export default function RosterTabStrip({ tab, onChange }: Props) {
  return (
    <div className="flex w-fit max-w-full gap-1.5 overflow-x-auto scrollbar-none rounded-xl bg-neutral-100 p-1" role="tablist" aria-label="Breakdown roster sections">
      {ROSTER_TABS.map((t) => {
        const active = t.key === tab;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={`interactive shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold sm:text-sm ${
              active ? 'bg-surface-raised text-ink shadow-sm' : 'text-neutral-500 hover:bg-surface-raised/50 hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
