'use client';

import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { cn } from '@/lib/utils';
import type { TowVendorDto } from '@/lib/mobile/types';

interface DispatchTowSheetProps {
  isOpen: boolean;
  onClose: () => void;
  recoveryId: string;
  /** Display label: vehicle plate / number. */
  vehicleLabel: string;
  /** Display label: customer name (may be empty). */
  customerLabel: string;
  /** Called after a successful dispatch so the parent can invalidate the detail query. */
  onSuccess: () => void;
}

/**
 * Bottom-sheet for dispatching a tow to a recovery.
 *
 * Mirrors the native Android DispatchTowSheet.kt:
 *  - Vendor picker: vertical list of selectable cards (easier to tap than a
 *    dropdown for the small vendor count).
 *  - Destination field (optional, text).
 *  - Notes field (optional, textarea).
 *  - Dispatch button disabled until vendor selected, loading while in-flight.
 *
 * POST /api/mobile/recoveries/{id}/tow-dispatch → { vendorId, destination?, notes? }
 */
export default function DispatchTowSheet({
  isOpen,
  onClose,
  recoveryId,
  vehicleLabel,
  customerLabel,
  onSuccess,
}: DispatchTowSheetProps) {
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [destination, setDestination] = useState('');
  const [notes, setNotes] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  // Fetch tow vendors (stale for 5 min — rarely changes)
  const { data: vendors = [], isLoading: vendorsLoading } = useQuery<TowVendorDto[], Error>({
    queryKey: ['mobile-tow-vendors'],
    queryFn: ({ signal }) =>
      mobileApi.get<TowVendorDto[]>('/api/mobile/tow-vendors', signal),
    enabled: isOpen,
    staleTime: 5 * 60 * 1000,
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess fires the onSuccess prop; the parent recovery page invalidates ['mobile-recovery', id] in that callback
  const { mutate: dispatch, isPending } = useMutation({
    mutationFn: () =>
      mobileApi.post<unknown>(`/api/mobile/recoveries/${recoveryId}/tow-dispatch`, {
        vendorId: selectedVendorId,
        destination: destination.trim() || undefined,
        notes: notes.trim() || undefined,
      }),
    onSuccess: () => {
      onSuccess();
      handleClose();
    },
    onError: (err) => {
      setServerError(
        err instanceof MobileApiError ? err.message : 'Failed to dispatch tow',
      );
    },
  });

  function handleClose() {
    setSelectedVendorId(null);
    setDestination('');
    setNotes('');
    setServerError(null);
    onClose();
  }

  const subtitle =
    [vehicleLabel, customerLabel].filter(Boolean).join(' · ') || undefined;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleClose}
      variant="sheet-bottom"
      ariaLabel="Dispatch Tow"
      blockBackdropClose={isPending}
      header={
        <div>
          <p className="text-base font-semibold text-neutral-900">Dispatch Tow</p>
          {subtitle && (
            <p className="mt-0.5 text-xs text-neutral-500">{subtitle}</p>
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
            onClick={() => { setServerError(null); dispatch(); }}
            disabled={!selectedVendorId || isPending}
            loading={isPending}
            type="button"
          >
            {isPending ? 'Dispatching…' : 'Dispatch'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-6 py-4">
        {serverError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {serverError}
          </div>
        )}

        {/* Vendor picker */}
        <Field label="Tow Vendor" required>
          {vendorsLoading ? (
            <p className="text-xs text-neutral-400">Loading vendors…</p>
          ) : vendors.length === 0 ? (
            <p className="text-xs text-neutral-500">No tow vendors available.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {vendors.map((vendor) => {
                const selected = vendor.id === selectedVendorId;
                return (
                  <button
                    key={vendor.id}
                    type="button"
                    onClick={() => setSelectedVendorId(vendor.id)}
                    className={cn(
                      'flex w-full items-start justify-between rounded-md border px-3 py-2.5 text-left transition-colors',
                      selected
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-neutral-900'
                        : 'border-neutral-200 bg-white text-neutral-700 hover:border-[var(--color-warm-border)] hover:bg-[var(--color-muted-bg)]',
                    )}
                    aria-pressed={selected}
                  >
                    <div>
                      <p className="text-sm font-semibold">{vendor.name}</p>
                      {vendor.coverageArea && (
                        <p className="mt-0.5 text-xs text-neutral-400">
                          {vendor.coverageArea}
                        </p>
                      )}
                    </div>
                    {vendor.phone && (
                      <p className="shrink-0 text-xs text-neutral-400">{vendor.phone}</p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </Field>

        <Input
          label="Destination (optional)"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          placeholder="e.g. Workshop, Towing yard"
          autoComplete="off"
        />

        <Textarea
          label="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="Additional instructions for the driver…"
        />
      </div>
    </Dialog>
  );
}
