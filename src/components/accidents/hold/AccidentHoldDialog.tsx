'use client';

import { useId } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Dialog from '@/components/ui/Dialog';
import { HOLD_OVERRIDE_MIN, holdCaseHref, holdHeadline } from '@/lib/accidents/bookingHold';
import type { HoldDialogState } from './useHoldOverride';

interface AccidentHoldDialogProps {
  state: HoldDialogState | null;
  loading?: boolean;
}

function CaseLink({ caseId }: { caseId: string | null }) {
  if (!caseId) return null;
  return (
    <a
      href={holdCaseHref(caseId)}
      target="_blank"
      rel="noopener noreferrer"
      className="interactive inline-block rounded text-sm font-semibold text-charcoal underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
    >
      Open the accident case
    </a>
  );
}

const BlockedIcon = (
  <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636" />
  </svg>
);

/** No override right: one acknowledgement, naming the incident and who can release the vehicle. */
function BlockedNotice({ state }: { state: HoldDialogState }) {
  const titleId = useId();
  const { conflict, onClose } = state;
  const ref = conflict.hold.incidentNo ?? 'the accident case';
  return (
    <Dialog isOpen onClose={onClose} variant="modal" size="sm" ariaLabelledBy={titleId}>
      <div className="space-y-4 p-6">
        <div className="flex gap-4">
          <div className="mt-0.5 shrink-0 text-[var(--status-danger-fg)]">{BlockedIcon}</div>
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-semibold text-neutral-900">Vehicle on accident hold</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">
              {holdHeadline(conflict.hold)} It cannot be booked out until {ref} is repaired and cleared.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Ask a manager to override the hold, or the CCE handling the case to clear it.
            </p>
          </div>
        </div>
        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <CaseLink caseId={conflict.hold.caseId} />
          <Button variant="primary" onClick={onClose}>OK</Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Shown when a booking came back 409 ACCIDENT_HOLD. Users holding
 * accidents:override-hold give a reason (audited on the case) and the
 * booking is retried; everyone else is told who can release the vehicle.
 */
export default function AccidentHoldDialog({ state, loading = false }: AccidentHoldDialogProps) {
  if (!state) return null;
  if (!state.conflict.canOverride) return <BlockedNotice state={state} />;
  const { conflict, onOverride, onClose } = state;
  const headline = holdHeadline(conflict.hold);
  const ref = conflict.hold.incidentNo ?? 'the accident case';

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={({ reason }) => onOverride(reason)}
      variant="warning"
      loading={loading}
      title="Override accident hold?"
      description={`${headline} Booking it out anyway is recorded on ${ref} with your name and reason.`}
      confirmLabel="Override and book"
      reason={{ label: 'Reason for the override', placeholder: 'e.g. Customer accepted the dent; vehicle checked and roadworthy', minLength: HOLD_OVERRIDE_MIN }}
    >
      <CaseLink caseId={conflict.hold.caseId} />
    </ConfirmDialog>
  );
}
