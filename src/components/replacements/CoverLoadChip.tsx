'use client';

import { coverLoadChipLabel, type CoverLoad } from '@/lib/replacementChain';

/**
 * "Covers 3" — a cover vehicle holding more than one contract vehicle at
 * once (VEH12 out for Veh 1, Veh 2 and Veh 3). Renders nothing for the normal
 * single-root case; the full list sits in the title.
 */
export default function CoverLoadChip({ load }: { load: CoverLoad | undefined }) {
  const label = coverLoadChipLabel(load);
  if (!label || !load) return null;
  const detail = load.roots
    .map((r) => `${r.rootVehicle}${r.days != null ? ` (${r.days}d)` : ''}`)
    .join(', ');
  return (
    <span
      title={`${load.coveringVehicle} covers ${detail}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--color-charcoal)]/30 bg-[var(--color-charcoal)]/8 px-1.5 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--color-charcoal)]"
    >
      <svg className="size-2.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
      </svg>
      {label}
    </span>
  );
}
