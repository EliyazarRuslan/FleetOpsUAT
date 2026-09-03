'use client';

import { useEffect, useRef, useState } from 'react';
import { mobileRequest, MobileApiError } from '@/lib/mobile/client';
import type {
  VehicleVoucherForm,
  VoucherFieldValue,
  VoucherFormData,
} from '@/lib/vehicleVouchers/types';

const AUTOSAVE_DELAY_MS = 800;

export interface VoucherDraftState {
  formData: VoucherFormData;
  isDraft: boolean;
  saving: boolean;
  savedFlash: boolean;
  saveError: string;
  handleChange: (key: string, value: VoucherFieldValue) => void;
}

/**
 * Local edits for one voucher: seeded from the server copy, autosaved while
 * the form is still a DRAFT. Debounced — a checklist run is dozens of taps,
 * and one PATCH per tap would fight the CCR's connection.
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
  const [saveError, setSaveError] = useState('');

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  // Seed local edits from the server copy on first load (render-phase sync —
  // no effect round-trip, so the first paint already shows the prefilled job
  // details).
  if (form && seededFor !== form.id) {
    setSeededFor(form.id);
    setFormData(form.formData ?? {});
  }

  const isDraft = form?.status === 'DRAFT';

  async function save(next: VoucherFormData) {
    setSaving(true);
    setSaveError('');
    try {
      await mobileRequest<VehicleVoucherForm>(`/api/mobile/voucher-forms/${voucherId}`, {
        method: 'PATCH',
        body: { formData: next },
      });
      setSavedFlash(true);
    } catch (err) {
      setSaveError(err instanceof MobileApiError ? err.message : 'Could not save your changes.');
    } finally {
      setSaving(false);
    }
  }

  function handleChange(key: string, value: VoucherFieldValue) {
    const next = { ...formData, [key]: value };
    setFormData(next);
    if (!isDraft) return;
    setSavedFlash(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(next), AUTOSAVE_DELAY_MS);
  }

  return { formData, isDraft, saving, savedFlash, saveError, handleChange };
}
