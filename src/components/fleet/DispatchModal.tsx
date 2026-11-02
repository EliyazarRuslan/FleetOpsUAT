'use client';

import Dialog from '@/components/ui/Dialog';

interface Props {
  vehicleNumber: string;
  onClose: () => void;
  onSelect: (urgency: 'URGENT' | 'NON_URGENT') => void;
  /** Eyebrow flow name — defaults to the fleet Non-Recovery dispatch. */
  flowLabel?: string;
}

export default function DispatchModal({ vehicleNumber, onClose, onSelect, flowLabel = 'Non-Recovery' }: Props) {
  return (
    <Dialog isOpen onClose={onClose} variant="modal" size="sm" ariaLabelledBy="dispatch-modal-title">
      <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-gb-dark)] px-5 py-4 text-white">
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-on-dark)]">
          Dispatch · {flowLabel}
        </p>
        <h2 id="dispatch-modal-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
          {vehicleNumber}
        </h2>
      </div>

      <div className="p-5">
        <p className="mb-4 text-sm text-neutral-600">
          Pick dispatch urgency. <b>Urgent</b> drops into the nearest detailing slot;{' '}
          <b>Non-urgent</b> parks on the Wait List for appointment scheduling.
        </p>

        <div className="grid gap-3">
          <button
            type="button"
            onClick={() => onSelect('URGENT')}
            className="interactive group flex items-start gap-3 rounded-lg border border-[var(--color-gb-alert)]/40 bg-[var(--color-gb-alert-soft)] px-4 py-3 text-left hover:bg-[var(--color-gb-alert)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-gb-alert)]/40"
          >
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-gb-alert)] text-white">
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold text-[var(--status-danger-fg)]">URGENT</p>
              <p className="mt-0.5 text-xs text-neutral-600">
                Create detailing job in the current time slot (or Wait List if the slot is full).
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelect('NON_URGENT')}
            className="interactive group flex items-start gap-3 rounded-lg border border-[var(--color-primary)]/40 bg-[var(--color-primary-50)] px-4 py-3 text-left hover:bg-[var(--color-primary)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
          >
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-primary)] text-black">
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold text-[var(--color-primary-dark)]">NON-URGENT</p>
              <p className="mt-0.5 text-xs text-neutral-600">
                Needs appointment. Parks on the Wait List under Command Center.
              </p>
            </div>
          </button>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="interactive rounded-md border border-neutral-200 bg-surface-raised px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    </Dialog>
  );
}
