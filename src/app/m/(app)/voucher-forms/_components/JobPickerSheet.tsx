'use client';

import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';

interface JobPickerSheetProps {
  /** The form being started, shown above the question (e.g. "Long-Term Rental"). */
  formLabel: string;
  /** `null` = manual voucher, nothing to auto-populate from. */
  onPick: (card: DetailingCard | null) => void;
  onClose: () => void;
  /** Set while the create request is in flight — locks the list. */
  busy?: boolean;
  error?: string;
}

/**
 * Job selector for a new voucher. Picking a detailing job is what makes the
 * voucher fill itself in — vehicle, company, hirer, address and job card all
 * come off the assignment card the CCR is already working — and its vehicle
 * decides Passenger or Commercial.
 */
export default function JobPickerSheet({
  formLabel,
  onPick,
  onClose,
  busy = false,
  error,
}: JobPickerSheetProps) {
  const { data, isLoading, error: loadError } = useQuery<AssignmentCard[]>({
    queryKey: ['mobile-assignments', 'voucher-picker'],
    queryFn: () => mobileApi.get<AssignmentCard[]>('/api/mobile/assignments'),
    staleTime: 30_000,
  });

  // Trap scopes to the sheet panel (not the overlay) so initial focus lands on
  // the first list action rather than the invisible backdrop button. Escape is
  // ignored while the create request is in flight.
  const sheetRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, sheetRef, {
    onEscape: () => {
      if (!busy) onClose();
    },
  });

  const jobs = (data ?? []).filter((c): c is DetailingCard => c.type === 'DETAILING');

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close job picker"
        onClick={onClose}
        disabled={busy}
        className="absolute inset-0 h-full w-full bg-black/40 backdrop-blur-[1px]"
      />

      <div
        ref={sheetRef}
        // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- dismissible bottom sheet matching BottomNav's More menu; the repo intentionally avoids native <dialog> (see components/ui/Dialog.tsx)
        role="dialog"
        aria-label="Select a job for this voucher"
        className="animate-slide-up motion-reduce:animate-none absolute inset-x-0 bottom-0 md:mx-auto md:max-w-xl max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-[var(--color-warm-border)] bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.12)]"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-xs bg-neutral-300" />

        <div className="px-5 pt-3 pb-2">
          <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
            {formLabel}
          </p>
          <h2 className="mt-1 text-base font-semibold text-[var(--color-charcoal)]">
            Fill from which job?
          </h2>
        </div>

        {error && (
          <p role="alert" className="mx-5 mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}

        <ul className="space-y-2 px-4 pb-4">
          {isLoading ? (
            <li className="flex justify-center py-8">
              <Spinner size="lg" />
            </li>
          ) : loadError ? (
            <li className="py-6 text-center text-sm text-[var(--color-danger)]">
              {loadError instanceof MobileApiError ? loadError.message : 'Could not load your jobs.'}
            </li>
          ) : jobs.length === 0 ? (
            <li className="py-6 text-center text-sm text-neutral-500">
              No detailing jobs assigned to you right now.
            </li>
          ) : (
            jobs.map((card) => (
              <li key={card.id}>
                <button
                  type="button"
                  onClick={() => onPick(card)}
                  disabled={busy}
                  className="interactive card flex min-h-[56px] w-full items-center gap-3 p-4 text-left hover:border-[var(--color-primary)] disabled:opacity-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-mobile-body font-semibold text-[var(--color-charcoal)]">
                      {card.vehicleNumber ?? card.detailNo ?? card.jobRef ?? card.id}
                    </span>
                    <span className="mt-0.5 block break-words text-mobile-support text-neutral-600">
                      {[card.company, card.assignedDetailNo ?? card.detailNo ?? card.jobRef]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </span>
                  </span>
                  <svg className="size-4 shrink-0 text-neutral-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                  </svg>
                </button>
              </li>
            ))
          )}
          <li>
            <button
              type="button"
              onClick={() => onPick(null)}
              disabled={busy}
              className="interactive flex min-h-[56px] w-full items-center gap-3 rounded-md border border-dashed border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 text-left disabled:opacity-50"
            >
              <svg className="size-5 shrink-0 text-neutral-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              <span>
                <span className="block text-mobile-body font-medium text-[var(--color-charcoal)]">
                  No job — fill manually
                </span>
                <span className="block text-mobile-support text-neutral-600">
                  Only date, time and your name are pre-filled
                </span>
              </span>
            </button>
          </li>
        </ul>
      </div>
    </div>
  );
}
