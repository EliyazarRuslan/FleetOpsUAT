'use client';

import type { DashTab } from '@/lib/managementDashboard/types';
import type { DashTabDef } from '../_lib/dashUrl';

interface Props {
  tabs: readonly DashTabDef[];
  tab: DashTab;
  onChange: (next: DashTab) => void;
}

/** Segmented tab strip — same shell as the Breakdown Roster module. */
export default function DashTabStrip({ tabs, tab, onChange }: Props) {
  return (
    <div className="flex w-fit max-w-full gap-1.5 overflow-x-auto scrollbar-none rounded-xl bg-neutral-100 p-1" role="tablist" aria-label="Management dashboard sections">
      {tabs.map((t) => {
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
