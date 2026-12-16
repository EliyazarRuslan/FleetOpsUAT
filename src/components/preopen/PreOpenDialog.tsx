'use client';

import { useId } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Dialog from '@/components/ui/Dialog';
import { preopenHeadline } from '@/lib/preopen/guard';
import { PREOPEN_OVERRIDE_MIN, preopenCheckHref } from '@/lib/preopen/types';
import type { PreOpenDialogState } from './usePreOpenOverride';

interface PreOpenDialogProps {
  state: PreOpenDialogState | null;
  loading?: boolean;
}

function CheckLink({ checkId }: { checkId: string | null }) {
  if (!checkId) return null;
  return (
    <a
      href={preopenCheckHref(checkId)}
      target="_blank"
      rel="noopener noreferrer"
      className="dashboard-touch interactive inline-block rounded text-sm font-semibold text-ink underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      Open the pre-open check
    </a>
  );
}

const BlockedIcon = (
  <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636" />
  </svg>
);

/** No override right: one acknowledgement, naming the check and who can release the vehicle. */
function BlockedNotice({ state }: { state: PreOpenDialogState }) {
  const titleId = useId();
  const { conflict, onClose } = state;
  const ref = conflict.state.ref ?? 'its pre-open check';
  return (
    <Dialog isOpen onClose={onClose} variant="modal" size="sm" ariaLabelledBy={titleId}>
      <div className="space-y-4 p-6">
        <div className="flex gap-4">
          <div className="mt-0.5 shrink-0 text-[var(--status-danger-fg)]">{BlockedIcon}</div>
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-semibold text-ink">Vehicle not QC-passed</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">
              {preopenHeadline(conflict.state)}. It cannot be handed over until a QC Lead signs off {ref}.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Ask a manager to override, or a QC Lead to sign the vehicle off as Ready for Delivery.
            </p>
          </div>
        </div>
        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <CheckLink checkId={conflict.state.checkId} />
          <Button variant="primary" onClick={onClose}>OK</Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Shown when a handover came back 409 PREOPEN_REQUIRED. Users holding
 * preopen:override give a reason (audited on the pre-open trail before the
 * booking) and the handover is retried; everyone else is told who can release it.
 */
export default function PreOpenDialog({ state, loading = false }: PreOpenDialogProps) {
  if (!state) return null;
  if (!state.conflict.canOverride) return <BlockedNotice state={state} />;
  const { conflict, onOverride, onClose } = state;

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={({ reason }) => onOverride(reason)}
      variant="warning"
      loading={loading}
      title="Deliver without QC sign-off?"
      description={`${preopenHeadline(conflict.state)}. Handing it over anyway is recorded on the pre-open trail with your name and reason.`}
      confirmLabel="Override and continue"
      reason={{ label: 'Reason for the override', placeholder: 'e.g. Customer waiting; vehicle walked round and roadworthy', minLength: PREOPEN_OVERRIDE_MIN }}
    >
      <CheckLink checkId={conflict.state.checkId} />
    </ConfirmDialog>
  );
}
