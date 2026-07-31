import { Suspense } from 'react';

// The selected plate lives in `?vehicle=` so a lookup is shareable, and
// useSearchParams needs a Suspense boundary — same pattern as close-rentals.
export default function VehicleHistoryLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
