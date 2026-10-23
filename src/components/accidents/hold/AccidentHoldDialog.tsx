'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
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

/**
 * Shown when a booking came back 409 ACCIDENT_HOLD. Users holding
 * accidents:override-hold give a reason (audited on the case) and the
 * booking is retried; everyone else is told who can release the vehicle.
 */
export default function AccidentHoldDialog({ state, loading = false }: AccidentHoldDialogProps) {
  if (!state) return null;
  const { conflict, onOverride, onClose } = state;
  const headline = holdHeadline(conflict.hold);
  const ref = conflict.hold.incidentNo ?? 'the accident case';

  if (!conflict.canOverride) {
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={onClose}
        variant="danger"
        title="Vehicle on accident hold"
        description={`${headline} It cannot be booked out until ${ref} is repaired and cleared. Ask a manager to override the hold, or the CCE handling the case to clear it.`}
        confirmLabel="OK"
        cancelLabel="Close"
      >
        <CaseLink caseId={conflict.hold.caseId} />
      </ConfirmDialog>
    );
  }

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
