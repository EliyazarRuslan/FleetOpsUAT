'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import { accidentSasEnabledInBrowserBundle } from '@/lib/accidents/flag';
import AccidentWizard from '../_components/AccidentWizard';

/** One SAS statement — `?id=` is its id or `cr-<clientReportId>` (static, precached route). */
export default function AccidentReportPage() {
  const router = useRouter();
  const ref = useSearchParams().get('id') ?? '';
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Accident statement" leading={<MobileBackButton onClick={() => router.back()} />} />
      {accidentSasEnabledInBrowserBundle() && ref ? (
        <AccidentWizard key={ref} statementRef={ref} />
      ) : (
        <MobileEmptyState title="Statement not available" description="Open it from Accident report under More." />
      )}
    </div>
  );
}
