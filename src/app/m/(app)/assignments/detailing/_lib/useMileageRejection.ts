'use client';

import { useState } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import { MILEAGE_BELOW_SERVICE, mileageRejectionFrom, mileageRejectionNotice, type MileageRejection } from '@/lib/mobile/mileageRejection';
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
  /** Put the refused reading back in the Current Mileage field, flagged. */
  flagField: (r: MileageRejection) => void;
}

/**
 * Recovery-lane Current Mileage refused by the server (400
 * `MILEAGE_BELOW_SERVICE`). Queued: while the set-aside Save / Submit is in
 * the queue, `notice` is the persistent banner text, and the form is
 * restored from it once (values + the refused reading, flagged). Live:
 * `flagLive(err)` flags the field inline and reports whether it handled it.
 */
export function useMileageRejection({ clientReportId, ready, onRestore, flagField }: UseMileageRejectionArgs) {
  const { items } = useOfflineQueue();
  const refused = mileageRefusedItem(items, clientReportId);
  const [restored, setRestored] = useState<string | null>(null);
  const key = refused ? `${refused.id}@${refused.createdAt}` : null;
  // Restore once per refused copy, during render (no effect round-trip) —
  // later renders never overwrite what the CCR is correcting.
  if (ready && refused?.needsAttention && key !== restored) {
    setRestored(key);
    onRestore(queuedFormPatch(refused));
    flagField(refused.needsAttention);
  }

  return {
    notice: refused?.needsAttention ? mileageRejectionNotice(refused.needsAttention) : null,
    flagLive(err: unknown): boolean {
      if (!(err instanceof MobileApiError) || err.code !== MILEAGE_BELOW_SERVICE) return false;
      const r = mileageRejectionFrom(err.body);
      if (!r) return false;
      flagField(r);
      return true;
    },
  };
}
