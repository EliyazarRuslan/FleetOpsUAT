import { Suspense } from 'react';

// useSearchParams (shareable date-range URLs) requires a Suspense boundary —
// same pattern as close-rentals.
export default function ReportDashboardLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
