'use client';

import { Suspense } from 'react';
import IncentivesScreen from '@/components/incentives/IncentivesScreen';
import Loading from './loading';

/**
 * Incentives — the Employee Monthly Time Record (GBCR paper form, digitised).
 * The old tab strip (CCR Claims / SRT Claims / Ledger / Summary / Job
 * Statement) was removed 2026-08-18; the record sheet IS the module now.
 * Mobile claims flow straight into it (Time In/Out, OT window, detail counts,
 * Amount $ (CCR) suggestions). Deep links: ?tab=time-record&month=yyyy-MM&crew=<mobileUserId>.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function IncentivesPage() {
  // useSearchParams requires a Suspense boundary when the route is prerendered.
  return (
    <Suspense fallback={<Loading />}>
      <IncentivesScreen />
    </Suspense>
  );
}
