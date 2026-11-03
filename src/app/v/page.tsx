import type { Metadata } from 'next';
import { Suspense } from 'react';
import VendorHome, { VendorHomeFallback } from './_components/VendorHome';

export const metadata: Metadata = {
  title: 'Your jobs · Vendor portal · GBCR FleetOps',
  robots: { index: false, follow: false },
};

export default function VendorHomePage() {
  // useSearchParams (bucket/page URL state) needs a Suspense boundary so the
  // shell around it can still prerender (Next 16 use-search-params docs).
  return (
    <Suspense fallback={<VendorHomeFallback />}>
      <VendorHome />
    </Suspense>
  );
}
