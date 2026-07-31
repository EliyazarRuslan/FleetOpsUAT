'use client';

import PlateSearchInput from './PlateSearchInput';

/**
 * Landing state — the page is a search box until a plate is chosen, so the
 * search is the composition rather than a control bolted above a table.
 */
export default function SearchHero({ onSelect }: { onSelect: (vehicleNumber: string) => void }) {
  return (
    <section className="animate-fade-in mx-auto flex min-h-[58vh] w-full max-w-xl flex-col justify-center py-12">
      <p className="text-[11px] font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">
        Vehicle History
      </p>

      <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-charcoal sm:text-4xl">
        Everything that ever happened
        <br className="hidden sm:block" /> to one vehicle.
      </h1>

      <p className="mt-3 text-sm leading-relaxed text-neutral-600">
        Jobs, breakdowns, workshop visits, accidents, rentals, washes, inspections, LTA records and
        edits — one thread, newest first.
      </p>

      <div className="mt-8">
        <PlateSearchInput onSelect={onSelect} autoFocus placeholder="Type a vehicle number…" />
      </div>

      <p className="mt-3 text-xs text-neutral-500">
        Start typing a plate — e.g. <span className="text-tabular font-semibold text-neutral-600">SNV</span> — then pick from
        the list, or press Enter to look up exactly what you typed.
      </p>
    </section>
  );
}
