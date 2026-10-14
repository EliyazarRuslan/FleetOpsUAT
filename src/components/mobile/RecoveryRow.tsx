'use client';

import { cn } from '@/lib/utils';
import Button from '@/components/ui/Button';
import { recoveryWorkflow } from '@/lib/mobile/workflows';
import type { RecoveryDto } from '@/lib/mobile/types';
import {
  recoveryFacts,
  recoveryJobType,
  recoveryMeta,
  recoveryOwnership,
  recoveryRefs,
  recoverySignal,
} from './recovery-row/recoveryRow.helpers';
import HoldBanner from './recovery-row/HoldBanner';
import VehicleIdentity from './kit/VehicleIdentity';
import VehicleRefs from './kit/VehicleRefs';
import VisitProgress from './kit/VisitProgress';

/**
 * List item shape for the recoveries screen. `detailId` is the human-readable
 * job reference served by /api/mobile/recoveries; kept optional here so the row
 * stays compatible while the API DTO picks the field up.
 */
export type RecoveryListItem = RecoveryDto & {
  detailId?: string | null;
  /** Source fc_detailing_jobs.id — tap opens the Recoveries Form on this job. */
  sourceJobId?: string | null;
};

interface RecoveryRowProps {
  recovery: RecoveryListItem;
  onClick: () => void;
  /** Renders the Accept button on unclaimed pool rows. */
  onAccept?: () => void;
  accepting?: boolean;
  className?: string;
}

/** Field progress for a job the caller holds and is still working. */
function myProgress(r: RecoveryDto) {
  if (!r.mine || r.atWorkshop || r.status?.toUpperCase() === 'RESOLVED') return null;
  return recoveryWorkflow(r.recoveryStatus);
}

/**
 * One recovery card: plate-led identity, one urgency signal, neutral needs
 * (tow / replacement), ownership in words and the next action — Accept for
 * the open pool, progress for your own job. References and customer sit
 * behind "Job details". The plate is a stretched button (whole card opens);
 * Accept and the disclosure sit above it, so no controls are nested.
 */
export default function RecoveryRow({ recovery, onClick, onAccept, accepting, className }: RecoveryRowProps) {
  const progress = myProgress(recovery);
  return (
    <article className={cn('card relative flex flex-col gap-2 p-4', className)}>
      <VehicleIdentity
        plate={recovery.vehiclePlate || recovery.vehicleNumber || '—'}
        model={recovery.vehicleModel}
        jobType={recoveryJobType(recovery)}
        task={recovery.summary}
        location={recovery.location}
        ownership={recoveryOwnership(recovery)}
        signal={recoverySignal(recovery)}
        meta={recoveryMeta(recovery)}
        facts={recoveryFacts(recovery)}
        onOpen={onClick}
        openHint="open recovery"
      />
      {/* Week-lead hold — PENDED / PEND_REPLACEMENT with the reason. */}
      <HoldBanner recovery={recovery} />
      {progress && <VisitProgress workflow={progress} compact />}
      <VehicleRefs refs={recoveryRefs(recovery)} />
      {onAccept && (
        <Button
          size="lg"
          className="relative z-10 w-full text-mobile-body font-semibold"
          loading={accepting}
          disabled={accepting}
          onClick={onAccept}
        >
          {accepting ? 'Accepting…' : 'Accept job'}
        </Button>
      )}
    </article>
  );
}
