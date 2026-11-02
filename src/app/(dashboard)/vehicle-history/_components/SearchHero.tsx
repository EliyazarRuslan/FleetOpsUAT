'use client';

import PlateSearchInput from './PlateSearchInput';

/**
 * Landing state — the page is a search box until a plate is chosen, so the
 * search is the composition rather than a control bolted above a table.
 */
export default function SearchHero({ onSelect, selected = false }: { onSelect: (vehicleNumber: string) => void; selected?: boolean }) {
  return (
    <section className="space-y-3">
      <div className="signature-page-header">
        <h1 className="text-2xl font-semibold tracking-tight text-charcoal">Vehicle History</h1>
        <p className="mt-1 text-sm text-neutral-600">Search a vehicle to view its operational history.</p>
      </div>
      <div className="card p-4">
        <div className="max-w-xl"><PlateSearchInput onSelect={onSelect} autoFocus={!selected} placeholder="e.g. SMA3669S" /></div>
      </div>
    </section>
  );
}
