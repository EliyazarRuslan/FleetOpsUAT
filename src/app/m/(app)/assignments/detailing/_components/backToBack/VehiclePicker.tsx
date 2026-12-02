'use client';

import { useQuery } from '@tanstack/react-query';
import MobileButton from '@/components/mobile/kit/MobileButton';
import Spinner from '@/components/ui/spinner';
import { BACK_TO_BACK_EMPTY_LIST, BACK_TO_BACK_NEEDS_SIGNAL } from '@/lib/backToBack/copy';
import { backToBackErrorText, eligibleQueryKey, loadEligible, type EligibleVehicle } from './backToBackApi';
import { StepError } from './StepParts';

interface VehiclePickerProps {
  jobId: string;
  /** The phone has signal (navigator). */
  online: boolean;
  /** `company` = who A stays with, as the server will store it (null when not sent). */
  onPick: (vehicle: EligibleVehicle, company: string | null) => void;
  /** Back to the replacement check (its other choices). */
  onBack: () => void;
}

const LOAD_FAILED = 'Could not load the vehicles. Try again.';

/** Step 1: the customer's other leased vehicles the server allows. */
export default function VehiclePicker({ jobId, online, onPick, onBack }: VehiclePickerProps) {
  const q = useQuery({
    queryKey: eligibleQueryKey(jobId),
    queryFn: ({ signal }) => loadEligible(jobId, signal),
    retry: false,
    staleTime: 0,
  });
  const backButton = (
    <MobileButton variant="secondary" onClick={onBack}>Back</MobileButton>
  );

  if (!online || q.isPaused) {
    return <StepError message={BACK_TO_BACK_NEEDS_SIGNAL} action={backButton} />;
  }
  if (q.isError) return <StepError message={backToBackErrorText(q.error, LOAD_FAILED)} action={backButton} />;
  if (q.isPending) {
    return (
      <div className="flex justify-center py-8" role="status" aria-label="Loading vehicles">
        <Spinner size="lg" />
      </div>
    );
  }
  const vehicles = q.data.vehicles;
  const company = q.data.company?.trim() || null;
  if (vehicles.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded-mobile-card border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-3 py-3 text-mobile-support text-[var(--color-charcoal)]">
          {q.data.emptyMessage || BACK_TO_BACK_EMPTY_LIST}
        </p>
        {backButton}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-mobile-support text-neutral-600">Pick the car you collect instead.</p>
      <ul className="flex flex-col gap-2" aria-label="Vehicles for Back-To-Back">
        {vehicles.map((v) => (
          <li key={v.plate}>
            <button
              type="button"
              onClick={() => onPick(v, company)}
              className="interactive flex min-h-12 w-full flex-col items-start rounded-mobile-control border border-[var(--mobile-control-border)] bg-[var(--color-surface-raised)] px-3 py-2 text-left"
            >
              <span className="font-mono text-mobile-body font-semibold text-[var(--color-charcoal)]">{v.plate}</span>
              {(v.model || v.agreementNo) && (
                <span className="text-mobile-label text-neutral-500">
                  {[v.model, v.agreementNo && `Agreement ${v.agreementNo}`].filter(Boolean).join(' · ')}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {backButton}
    </div>
  );
}
