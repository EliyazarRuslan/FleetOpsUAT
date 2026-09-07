'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MobileApiError } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { idbStorage } from '@/lib/offline/idbStorage';
import { listQueued, type QueuedItem } from '@/lib/offline/queue';
import type {
  VehicleVoucherForm,
  VoucherFieldValue,
  VoucherFormData,
} from '@/lib/vehicleVouchers/types';

/** Debounce window between the last keystroke and the autosave PATCH. */
const AUTOSAVE_DELAY_MS = 800;

/** Local mirror key — shared by the write in `save()` and the read in the seed effect below. */
function voucherMirrorKey(voucherId: string): string {
  return `voucher-draft:${voucherId}`;
}

function draftQueueId(voucherId: string): string {
  return `voucher:${voucherId}:draft`;
}

/** Query key for the voucher record itself — kept in step with `[id]/page.tsx`'s `useQuery`. */
function voucherQueryKey(voucherId: string): readonly [string, string] {
  return ['mobile-voucher-form', voucherId] as const;
}

interface StoredDraft {
  formData: VoucherFormData;
  savedAt: number;
}

/** Tolerates a missing/corrupt/legacy entry — the server copy wins when this returns `null`. */
function parseStoredDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDraft> | null;
    if (parsed && typeof parsed === 'object' && parsed.formData && typeof parsed.savedAt === 'number') {
      return { formData: parsed.formData, savedAt: parsed.savedAt };
    }
  } catch {
    // ignore — malformed local mirror, fall through to the server copy
  }
  return null;
}

export interface VoucherDraftState {
  formData: VoucherFormData;
  isDraft: boolean;
  saving: boolean;
  savedFlash: boolean;
  /** True once the last autosave was parked in the offline queue rather than confirmed by the server. */
  savedOffline: boolean;
  saveError: string;
  /** The voucher left DRAFT on the server while this device still had it open (signed/voided elsewhere). */
  locked: boolean;
  handleChange: (key: string, value: VoucherFieldValue) => void;
}

/**
 * Local edits for one voucher: seeded from the server copy, autosaved
 * through the offline queue (`submitOrQueue`) while the form is still a
 * DRAFT. Debounced — a checklist run is dozens of taps, and one PATCH per
 * tap would fight the CCR's connection.
 *
 * Every autosave also mirrors `{ formData, savedAt }` into `idbStorage`
 * under `voucher-draft:<id>` so the edits survive a reopen before the queued
 * PATCH has synced. The queue item id (`voucher:<id>:draft`) is stable, so
 * re-queuing an edit made moments later overwrites the prior one instead of
 * stacking (last write wins).
 *
 * On seed, a local mirror is only adopted over the server copy when ALL of:
 *  - it is newer than the server's `updatedAt` (falling back to `createdAt`
 *    for a voucher never patched before),
 *  - its queue item is still pending (not `failed` — a set-aside item is not
 *    "still queued"), and
 *  - the runner has not already typed something for THIS voucher while that
 *    check (two IndexedDB round-trips) was still in flight — `dirtyRef`
 *    guards against the async seed clobbering a live keystroke.
 *
 * A 409 on save means the voucher moved off DRAFT server-side (signed or
 * voided elsewhere): the stale local mirror is dropped, the voucher query is
 * invalidated so the read-only view picks up the real record, and the editor
 * locks — no further autosave is attempted this session.
 */
export function useVoucherDraft(
  form: VehicleVoucherForm | undefined,
  voucherId: string,
): VoucherDraftState {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState<VoucherFormData>({});
  // Which loaded voucher the local edits belong to — re-seeds if the route
  // swaps to another voucher without unmounting.
  const [seededFor, setSeededFor] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [locked, setLocked] = useState(false);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set on the first edit made against the currently seeded voucher; reset
  // whenever a new voucher is (re-)seeded. See the seed effect below.
  const dirtyRef = useRef(false);

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  // Seed local edits from the server copy on first load (render-phase sync —
  // no effect round-trip, so the first paint already shows the prefilled job
  // details). The effect below may still replace this with a newer local
  // mirror once it resolves, unless the runner has typed in the meantime.
  if (form && seededFor !== form.id) {
    setSeededFor(form.id);
    setFormData(form.formData ?? {});
    setSavedOffline(false);
    setLocked(false);
  }

  useEffect(() => {
    if (!form) return;
    // Reset here (an effect), not in the render-phase seed above — refs
    // must not be written during render. No user interaction can land
    // between that render committing and this effect running, so the
    // timing is equivalent to resetting it right when the new voucher seeds.
    dirtyRef.current = false;
    let cancelled = false;
    const reference = form.updatedAt ?? form.createdAt;
    const referenceMs = new Date(reference).getTime();
    void (async () => {
      const stored = parseStoredDraft(await idbStorage.getItem(voucherMirrorKey(voucherId)));
      if (!stored || stored.savedAt <= referenceMs || dirtyRef.current) return;

      let queued: QueuedItem[];
      try {
        queued = await listQueued();
      } catch (err) {
        console.error(`[useVoucherDraft] failed to check the offline queue for voucher ${voucherId}:`, err);
        return;
      }
      // A set-aside (`failed`) item is not pending — it will never replay on
      // its own, so its mirror is not "still queued" either.
      const stillQueued = queued.some((item) => item.id === draftQueueId(voucherId) && !item.failed);
      if (cancelled || !stillQueued || dirtyRef.current) return;

      // Drop any timer left over from a pre-seed edit so that stale value
      // never gets PATCHed on top of the mirror being adopted now.
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      setFormData(stored.formData);
      setSavedOffline(true);
    })();
    return () => {
      cancelled = true;
    };
    // Only re-check when the voucher identity changes, not on every field edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form?.id, voucherId]);

  const isDraft = form?.status === 'DRAFT' && !locked;

  async function save(next: VoucherFormData) {
    setSaving(true);
    setSaveError('');
    try {
      await idbStorage.setItem(voucherMirrorKey(voucherId), JSON.stringify({ formData: next, savedAt: Date.now() }));
      const outcome = await submitOrQueue<VehicleVoucherForm>({
        id: draftQueueId(voucherId),
        url: `/api/mobile/voucher-forms/${voucherId}`,
        method: 'PATCH',
        body: { formData: next },
        kind: 'voucher-draft',
      });
      if (outcome.status === 'sent') {
        await idbStorage.removeItem(voucherMirrorKey(voucherId));
        setSavedFlash(true);
      } else {
        setSavedOffline(true);
      }
    } catch (err) {
      if (err instanceof MobileApiError) {
        setSaveError(err.message);
        if (err.status === 409) {
          // The voucher left DRAFT elsewhere (signed/voided) — the local
          // mirror is stale, the editor locks, and the cached record is
          // invalidated so the read-only view reflects what actually happened.
          setLocked(true);
          await idbStorage.removeItem(voucherMirrorKey(voucherId));
          void queryClient.invalidateQueries({ queryKey: voucherQueryKey(voucherId) });
        }
      } else {
        setSaveError('Could not save your changes.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleChange(key: string, value: VoucherFieldValue) {
    dirtyRef.current = true;
    const next = { ...formData, [key]: value };
    setFormData(next);
    // Any edit invalidates the last save's status, whether it landed live or offline.
    setSavedFlash(false);
    setSavedOffline(false);
    if (!isDraft) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(next), AUTOSAVE_DELAY_MS);
  }

  return { formData, isDraft, saving, savedFlash, savedOffline, saveError, locked, handleChange };
}
