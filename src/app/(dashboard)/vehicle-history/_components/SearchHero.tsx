'use client';

import PlateSearchInput from './PlateSearchInput';

/**
 * The plate search card. The page header carries the title; this is the one
 * control the landing state is built around.
 */
export default function SearchHero({ onSelect, selected = false }: { onSelect: (vehicleNumber: string) => void; selected?: boolean }) {
  return (
    <section aria-label="Search a vehicle" className="card p-4">
      <div className="max-w-xl"><PlateSearchInput onSelect={onSelect} autoFocus={!selected} placeholder="e.g. SMA3669S" /></div>
    </section>
  );
}
