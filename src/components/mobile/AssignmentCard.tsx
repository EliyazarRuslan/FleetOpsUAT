'use client';

import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import Button from '@/components/ui/Button';
import type { WorkState } from '@/lib/mobile/statusLanguage';
import { detailingCardWorkflow } from '@/lib/mobile/workflows';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';
import { deriveAssignmentIdentity, routeFor } from './assignment-card/assignmentCard.helpers';
import EarlyJobTag from './kit/EarlyJobTag';
import DocumentToSignTag from './kit/DocumentToSignTag';
import VehicleIdentity from './kit/VehicleIdentity';
import VehicleRefs from './kit/VehicleRefs';
import VisitProgress from './kit/VisitProgress';

export type AssignmentCardVariant = 'default' | 'continue';

interface AssignmentCardProps {
  assignment: AssignmentCardType;
  className?: string;
  /** Local offline-queue state for this job (Saved on this phone / Sending / Needs retry). */
  queueState?: WorkState | null;
  /** Card comes from the Completed history feed. */
  completedView?: boolean;
  /** `continue` = the visit already started: larger plate, progress, Continue button. */
  variant?: AssignmentCardVariant;
}

/**
 * Mobile job card built on VehicleIdentity: plate first, job type + model,
 * short task, full address, assignee and one status signal. Job numbers sit
 * behind "Job details". The plate is a stretched button, so the whole card
 * opens the job without nesting controls.
 */
export default function AssignmentCard({
  assignment,
  className,
  queueState = null,
  completedView = false,
  variant = 'default',
}: AssignmentCardProps) {
  const router = useRouter();
  const view = deriveAssignmentIdentity(assignment, { queueState, completedView });
  const isContinue = variant === 'continue';
  const workflow = isContinue && assignment.type === 'DETAILING' ? detailingCardWorkflow(assignment) : null;
  const open = () => router.push(routeFor(assignment));
  // Rental agreement awaiting the customer's signature on this CCR's handover (never on history cards).
  const toSign = !completedView && assignment.type === 'DETAILING' && assignment.agreementToSign === true;

  return (
    <article
      className={cn(
        'card relative flex flex-col gap-2 p-4',
        isContinue && 'border-[var(--color-primary)] shadow-[var(--shadow-raised)]',
        className,
      )}
    >
      <VehicleIdentity
        plate={view.plate}
        model={view.model}
        jobType={view.jobType}
        task={view.task}
        location={view.location}
        ownership={view.ownership}
        signal={view.signal}
        meta={view.meta}
        size={isContinue ? 'lg' : 'md'}
        onOpen={open}
        openHint={isContinue ? 'continue visit' : 'open job'}
      >
        {view.earlyJob && <EarlyJobTag amount={view.earlyJob.amount} cutoff={view.earlyJob.cutoff} />}
        {toSign && <DocumentToSignTag />}
        {workflow && <VisitProgress workflow={workflow} className="mt-1" />}
      </VehicleIdentity>
      <VehicleRefs refs={view.refs} />
      {isContinue && (
        <Button size="lg" className="relative z-10 w-full text-mobile-body font-semibold" onClick={open}>
          Continue visit
        </Button>
      )}
    </article>
  );
}
