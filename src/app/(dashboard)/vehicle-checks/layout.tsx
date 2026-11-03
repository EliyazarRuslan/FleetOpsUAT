import { Suspense } from 'react';

// Filters and the open check live in the URL; useSearchParams needs a
// Suspense boundary (same pattern as vehicle-history).
export default function VehicleChecksLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
