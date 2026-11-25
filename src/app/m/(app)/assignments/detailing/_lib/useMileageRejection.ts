'use client';

import { useState } from 'react';
import { mileageRejectionNotice } from '@/lib/mobile/mileageRejection';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { FormState } from '../_components/types';
import { mileageRefusedItem, queuedFormPatch } from './queuedMileageRestore';

interface UseMileageRejectionArgs {
  /** The form's stable report id — the queue ids are `id` (Submit) and `id:save` (Save). */
  clientReportId: string;
  /** The card prefill has landed, so a restore is not overwritten by it. */
  ready: boolean;
  /** Apply the queued form values. */
  onRestore: (patch: Partial<FormState>) => void;
}

/**
 * A recovery Save / Submit queued by an older build with a typed Current
 * Mileage the server refused (400 `MILEAGE_BELOW_SERVICE`). While that
 * set-aside item is in the queue, `notice` is the persistent banner text, and
 * the form is restored from it once. Recovery now reads the vehicle at
 * Collected like a detailing job, so nothing new is sent this way.
 */
export function useMileageRejection({ clientReportId, ready, onRestore }: UseMileageRejectionArgs) {
  const { items } = useOfflineQueue();
  const refused = mileageRefusedItem(items, clientReportId);
  const [restored, setRestored] = useState<string | null>(null);
  const key = refused ? `${refused.id}@${refused.createdAt}` : null;
  // Restore once per refused copy, during render (no effect round-trip) —
  // later renders never overwrite what the CCR is correcting.
  if (ready && refused?.needsAttention && key !== restored) {
    setRestored(key);
    onRestore(queuedFormPatch(refused));
  }

  return {
    notice: refused?.needsAttention ? mileageRejectionNotice(refused.needsAttention) : null,
  };
}
