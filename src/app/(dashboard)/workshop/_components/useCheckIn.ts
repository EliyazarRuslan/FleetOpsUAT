'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CheckInDraft } from './workshopJobs';

const EMPTY_DRAFT: CheckInDraft = { vehicleNumber: '', workshopName: '', repairType: 'SERVICING', mileageIn: '', wsNotes: '' };

/** POST /api/workshop body from the form draft (only fields the API accepts). */
function checkInPayload(d: CheckInDraft): Record<string, unknown> {
  return {
    vehicleNumber: d.vehicleNumber,
    workshopName: d.workshopName,
    repairType: d.repairType,
    mileageIn: d.mileageIn ? Number.parseInt(d.mileageIn, 10) : undefined,
    notes: d.wsNotes || undefined,
  };
}

/**
 * "Check in vehicle" state: open flag, the draft (kept while the modal is
 * closed so nothing typed is lost) and the create mutation.
 */
export function useCheckIn(onCreated: () => void) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CheckInDraft>(EMPTY_DRAFT);

  const create = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/workshop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(failed.error || `Check-in failed (${res.status})`);
      }
      return res.json();
    },
    onSuccess: async () => {
      await Promise.all(['workshop', 'fleet', 'command-center', 'workshop-summary'].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })));
      setOpen(false);
      setDraft(EMPTY_DRAFT);
      onCreated();
    },
  });

  return {
    open,
    draft,
    show: () => setOpen(true),
    hide: () => setOpen(false),
    patch: (p: Partial<CheckInDraft>) => setDraft((prev) => ({ ...prev, ...p })),
    submit: () => create.mutate(checkInPayload(draft)),
    isPending: create.isPending,
    error: create.isError ? create.error.message : null,
  };
}
