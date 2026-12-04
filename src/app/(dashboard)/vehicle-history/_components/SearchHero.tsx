'use client';

import PlateSearchInput from './PlateSearchInput';

/**
 * The plate search band. The page header carries the title; this is the one
 * control the landing state is built around.
 */
export default function SearchHero({ onSelect, vehicle = '' }: { onSelect: (vehicleNumber: string) => void; vehicle?: string }) {
  return (
    <section aria-label="Search a vehicle" className="flat-band">
      {/* Keyed on the plate: Back / a recent search refills the box with the plate on screen. */}
      <div className="max-w-xl"><PlateSearchInput key={vehicle} onSelect={onSelect} autoFocus={!vehicle} initialValue={vehicle} placeholder="e.g. SMA3669S" /></div>
    </section>
  );
}
