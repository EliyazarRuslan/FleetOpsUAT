'use client';

import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { cn } from '@/lib/utils';

/** One assignable SRT from GET /api/mobile/srt-roster. */
interface SrtRosterEntryDto {
  mobileUserId: string;
  webUserId: number;
  name: string;
  email: string;
}

interface AssignSrtSheetProps {
  isOpen: boolean;
  onClose: () => void;
  recoveryId: string;
  /** Display label: vehicle plate / number. */
  vehicleLabel: string;
  /** Current assignee name, used to preselect the matching roster row. */
  currentAssigneeName?: string | null;
  /** Called with the new assignee name so the parent can invalidate the detail query. */
  onSuccess: (assignedToName: string) => void;
}

/**
 * Bottom-sheet for assigning a recovery to an SRT.
 *
 * Follows the DispatchTowSheet idiom: roster loaded on open, single-select list
 * of tappable rows (44px targets), confirm disabled until a choice is made.
 *
 * POST /api/mobile/recoveries/{id}/assign → { mobileUserId }
 */
export default function AssignSrtSheet({
  isOpen,
  onClose,
  recoveryId,
  vehicleLabel,
  currentAssigneeName,
  onSuccess,
}: AssignSrtSheetProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  // Roster is stable for a shift — 5 min stale window, same as tow vendors.
  const { data: roster = [], isLoading: rosterLoading } = useQuery<SrtRosterEntryDto[], Error>({
    queryKey: ['mobile-srt-roster'],
    queryFn: ({ signal }) =>
      mobileApi.get<SrtRosterEntryDto[]>('/api/mobile/srt-roster', signal),
    enabled: isOpen,
    staleTime: 5 * 60 * 1000,
  });

  // Preselect the current assignee (matched by name — the detail DTO carries the
  // name, not the mobile user id) until the user picks someone else.
  const currentMatch = currentAssigneeName
    ? roster.find(
        (srt) => srt.name.trim().toLowerCase() === currentAssigneeName.trim().toLowerCase(),
      )
    : undefined;
  const activeId = selectedId ?? currentMatch?.mobileUserId ?? null;

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess fires the onSuccess prop; the parent recovery page invalidates ['mobile-recovery', id] in that callback
  const { mutate: assign, isPending } = useMutation({
    mutationFn: () =>
      mobileApi.post<{ assignedToName: string }>(
        `/api/mobile/recoveries/${recoveryId}/assign`,
        { mobileUserId: activeId },
      ),
    onSuccess: (result) => {
      const assignedName =
        result?.assignedToName ??
        roster.find((srt) => srt.mobileUserId === activeId)?.name ??
        '';
      onSuccess(assignedName);
      handleClose();
    },
    onError: (err) => {
      setServerError(
        err instanceof MobileApiError ? err.message : 'Failed to assign SRT',
      );
    },
  });

  function handleClose() {
    setSelectedId(null);
    setServerError(null);
    onClose();
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleClose}
      variant="sheet-bottom"
      ariaLabel="Assign to SRT"
      blockBackdropClose={isPending}
      header={
        <div>
          <p className="text-base font-semibold text-neutral-900">Assign to SRT</p>
          {vehicleLabel && (
            <p className="mt-0.5 text-xs text-neutral-500">{vehicleLabel}</p>
          )}
        </div>
      }
      footer={
        <div className="flex gap-3">
          <Button
            variant="command"
            size="md"
            className="flex-1"
            onClick={handleClose}
            disabled={isPending}
            type="button"
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            className="flex-1"
            onClick={() => { setServerError(null); assign(); }}
            disabled={!activeId || isPending}
            loading={isPending}
            type="button"
          >
            {isPending ? 'Assigning…' : 'Assign'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-6 py-4">
        {serverError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {serverError}
          </div>
        )}

        {rosterLoading ? (
          <p className="text-xs text-neutral-600">Loading SRTs…</p>
        ) : roster.length === 0 ? (
          <p className="text-xs text-neutral-500">No SRTs available to assign.</p>
        ) : (
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="SRT roster">
            {roster.map((srt) => {
              const selected = srt.mobileUserId === activeId;
              return (
                <button
                  key={srt.mobileUserId}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSelectedId(srt.mobileUserId)}
                  className={cn(
                    'interactive flex min-h-11 w-full items-center gap-3 rounded-md border px-3 text-left',
                    selected
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-neutral-900'
                      : 'border-neutral-200 bg-white text-neutral-700 hover:border-[var(--color-warm-border)] hover:bg-[var(--color-muted-bg)]',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full border',
                      selected
                        ? 'border-[var(--color-primary)]'
                        : 'border-neutral-300',
                    )}
                    aria-hidden
                  >
                    {selected && (
                      <span className="size-2 rounded-full bg-[var(--color-primary)]" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-semibold">{srt.name}</span>
                    {srt.email && (
                      <span className="block break-words text-mobile-label text-neutral-600">
                        {srt.email}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}
