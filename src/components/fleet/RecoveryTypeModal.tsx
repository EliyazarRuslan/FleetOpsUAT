'use client';

import { useEffect } from 'react';

interface Props {
  vehicleNumber: string;
  onClose: () => void;
  onSelect: (incidentType: 'ACCIDENT' | 'BREAKDOWN') => void;
}

export default function RecoveryTypeModal({ vehicleNumber, onClose, onSelect }: Props) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/50 px-4 pt-20 pb-8 animate-fade-in sm:pt-24"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-type-modal-title"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="document"
      >
        <div className="border-b-[3px] border-[var(--color-gb-alert)] bg-[var(--color-gb-dark)] px-5 py-4 text-white">
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-gb-alert)]">
            Dispatch · Recovery
          </p>
          <h2 id="recovery-type-modal-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
            {vehicleNumber}
          </h2>
        </div>

        <div className="p-5">
          <p className="mb-4 text-sm text-neutral-600">
            Pick recovery type. <b>Accident</b> opens a damage/claim flow;{' '}
            <b>Breakdown</b> opens a mechanical recovery flow.
          </p>

          <div className="grid gap-3">
            <button
              type="button"
              onClick={() => onSelect('ACCIDENT')}
              className="interactive group flex items-start gap-3 rounded-lg border border-amber-300/60 bg-amber-50 px-4 py-3 text-left hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50"
            >
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-amber-500 text-white">
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-bold text-amber-700">ACCIDENT</p>
                <p className="mt-0.5 text-xs text-neutral-600">
                  Collision / damage. Triggers claims workflow + tow if needed.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelect('BREAKDOWN')}
              className="interactive group flex items-start gap-3 rounded-lg border border-[var(--color-gb-alert)]/40 bg-[var(--color-gb-alert-soft)] px-4 py-3 text-left hover:bg-[var(--color-gb-alert)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-gb-alert)]/40"
            >
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-gb-alert)] text-white">
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 0 0 4.486-6.336l-3.276 3.277a3.004 3.004 0 0 1-2.25-2.25l3.276-3.276a4.5 4.5 0 0 0-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437 1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008Z" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-bold text-[var(--color-gb-alert)]">BREAKDOWN</p>
                <p className="mt-0.5 text-xs text-neutral-600">
                  Mechanical failure. Standard recovery + workshop dispatch.
                </p>
              </div>
            </button>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="interactive rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
