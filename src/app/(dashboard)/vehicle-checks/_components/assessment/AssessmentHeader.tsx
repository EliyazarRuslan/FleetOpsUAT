'use client';

import { useDialogClose } from '@/components/ui/dialogClose';
import StatusBadge from '@/components/ui/StatusBadge';
import { ASSESSMENT_TITLE_ID, STATUS_LABEL, STATUS_TONE } from '../../_lib/assessment/format';
import type { AssessmentView } from '../../_lib/assessment/types';

/** The X goes through the Dialog's guarded close, so unsaved edits ask first. */
function CloseButton({ onClose }: { onClose: () => void }) {
  const guardedClose = useDialogClose() ?? onClose;
  return (
    <button
      type="button"
      onClick={guardedClose}
      aria-label="Close"
      className="interactive shrink-0 rounded-md p-1 text-[var(--color-band-fg-muted)] hover:text-[var(--color-band-fg)]"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}

function captionOf(v: AssessmentView): string {
  return [v.inputs.vehicle.model, v.customerName, v.agreementNo ? `Agreement ${v.agreementNo}` : null].filter(Boolean).join(' · ');
}

/** Head band: ref, plate, vehicle, customer, agreement and status (same band as the check drawer). */
export default function AssessmentHeader({ view, onClose }: { view: AssessmentView | undefined; onClose: () => void }) {
  return (
    <header className="flex items-start justify-between gap-4 border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-6 py-5 text-[var(--color-band-fg)]">
      <div className="min-w-0">
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">
          Damage assessment{view ? ` · ${view.ref}` : ''}
        </p>
        <h2 id={ASSESSMENT_TITLE_ID} className="mt-1 text-2xl font-semibold tabular-nums">{view?.vehicleNumber ?? 'Loading…'}</h2>
        {view && <p className="mt-1 text-sm text-[var(--color-band-fg-muted)]">{captionOf(view) || 'Customer unknown'}</p>}
        {view && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <StatusBadge tone={STATUS_TONE[view.status]} size="sm">{STATUS_LABEL[view.status]}</StatusBadge>
            {view.recomputed.outOfDate && <StatusBadge tone="warning" size="sm">Rate card changed — save to update</StatusBadge>}
          </div>
        )}
      </div>
      <CloseButton onClose={onClose} />
    </header>
  );
}
