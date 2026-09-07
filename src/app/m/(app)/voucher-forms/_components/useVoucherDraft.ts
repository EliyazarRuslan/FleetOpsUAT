'use client';

import { useEffect, useRef, useState } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { idbStorage } from '@/lib/offline/idbStorage';
import { listQueued } from '@/lib/offline/queue';
import type {
  VehicleVoucherForm,
  VoucherFieldValue,
  VoucherFormData,
} from '@/lib/vehicleVouchers/types';

const AUTOSAVE_DELAY_MS = 800;

function draftStorageKey(voucherId: string): string {
  return `voucher-draft:${voucherId}`;
}

function draftQueueId(voucherId: string): string {
  return `voucher:${voucherId}:draft`;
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
 * stacking (last write wins). On seed, a local mirror newer than the
 * server's `createdAt` is only trusted while its queue item still exists —
 * otherwise it is a stale leftover from a save that already landed.
 */
export function useVoucherDraft(
  form: VehicleVoucherForm | undefined,
  voucherId: string,
): VoucherDraftState {
  const [formData, setFormData] = useState<VoucherFormData>({});
  // Which loaded voucher the local edits belong to — re-seeds if the route
  // swaps to another voucher without unmounting.
  const [seededFor, setSeededFor] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [saveError, setSaveError] = useState('');
  // A 409 means the voucher moved off DRAFT server-side (e.g. signed on
  // another device) — stop autosaving until the route reloads with a fresh copy.
  const [locked, setLocked] = useState(false);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  // Seed local edits from the server copy on first load (render-phase sync —
  // no effect round-trip, so the first paint already shows the prefilled job
  // details). The effect below may still replace this with a newer local
  // mirror once it resolves.
  if (form && seededFor !== form.id) {
    setSeededFor(form.id);
    setFormData(form.formData ?? {});
    setSavedOffline(false);
    setLocked(false);
  }

  useEffect(() => {
    if (!form) return;
    let cancelled = false;
    const createdAtMs = new Date(form.createdAt).getTime();
    void (async () => {
      const stored = parseStoredDraft(await idbStorage.getItem(draftStorageKey(voucherId)));
      if (!stored || stored.savedAt <= createdAtMs) return;
      const queued = await listQueued();
      const stillQueued = queued.some((item) => item.id === draftQueueId(voucherId));
      if (cancelled || !stillQueued) return;
      setFormData(stored.formData);
      setSavedOffline(true);
    })();
    return () => {
      cancelled = true;
    };
    // Only re-check when the voucher identity changes, not on every field edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form?.id, voucherId]);

  const isDraft = form?.status === 'DRAFT';

  async function save(next: VoucherFormData) {
    setSaving(true);
    setSaveError('');
    try {
      await idbStorage.setItem(draftStorageKey(voucherId), JSON.stringify({ formData: next, savedAt: Date.now() }));
      const outcome = await submitOrQueue<VehicleVoucherForm>({
        id: draftQueueId(voucherId),
        url: `/api/mobile/voucher-forms/${voucherId}`,
        method: 'PATCH',
        body: { formData: next },
        kind: 'voucher-draft',
      });
      if (outcome.status === 'sent') {
        await idbStorage.removeItem(draftStorageKey(voucherId));
        setSavedOffline(false);
      } else {
        setSavedOffline(true);
      }
      setSavedFlash(true);
    } catch (err) {
      if (err instanceof MobileApiError) {
        setSaveError(err.message);
        if (err.status === 409) {
          // No longer DRAFT — the local mirror is stale, and further edits
          // in this session cannot save.
          setLocked(true);
          await idbStorage.removeItem(draftStorageKey(voucherId)).catch(() => undefined);
        }
      } else {
        setSaveError('Could not save your changes.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleChange(key: string, value: VoucherFieldValue) {
    const next = { ...formData, [key]: value };
    setFormData(next);
    if (!isDraft || locked) return;
    setSavedFlash(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(next), AUTOSAVE_DELAY_MS);
  }

  return { formData, isDraft, saving, savedFlash, savedOffline, saveError, handleChange };
}
