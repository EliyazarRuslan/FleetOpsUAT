'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { formatKm, parseMileage } from '@/lib/mileage';
import { fmtSgDate, todaySg } from '@/lib/sgTime';
import { toDateInput } from './fleetListing.helpers';

export const MIN_REASON = 10;
export const MAX_REASON = 500;
const MAX_KM = 999_999;
export const MAX_KM_DIGITS = 6;

export interface ServicingVehicle {
  id: string;
  vehicleNumber: string;
  lastServicingMileage: string;
  lastServicingDate: string;
}

export interface OdometerHint { latestOdometerKm: number | null; latestOdometerAt: string | null }

type CorrectResponse = {
  success: boolean;
  error?: string;
  latestOdometerKm?: number;
  data?: { lastServicingMileage: string; lastServicingDate: string };
};

type CorrectOutcome =
  | { kind: 'ok' }
  | { kind: 'conflict'; message: string }
  | { kind: 'error'; message: string };

async function patchServicing(
  id: string,
  payload: { lastServicingMileage: number; lastServicingDate: string; reason: string; acknowledgeAboveOdometer: boolean },
): Promise<CorrectOutcome> {
  const res = await fetch(`/api/fleet/${encodeURIComponent(id)}/servicing`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    // 4xx carry { success:false, error } from the route; 409 adds the odometer figure.
    const body = (await res.json().catch(() => null)) as CorrectResponse | null;
    if (res.status === 409) return { kind: 'conflict', message: body?.error ?? 'Mileage is above the latest odometer reading.' };
    return { kind: 'error', message: body?.error ?? `Correction failed (${res.status})` };
  }
  return { kind: 'ok' };
}

/** Field-level message for the typed mileage, or null when valid. */
export function mileageError(input: string): string | null {
  if (!input.trim()) return 'Enter the last servicing mileage.';
  const km = input.trim() === '0' ? 0 : parseMileage(input);
  if (km == null || km > MAX_KM) return `Enter a whole number up to ${formatKm(MAX_KM)} km.`;
  return null;
}

export function dateError(input: string): string | null {
  if (!input) return 'Enter the last servicing date.';
  if (input > todaySg()) return 'Last servicing date cannot be in the future.';
  return null;
}

/** "Latest reading: 116,438 km · 07 Oct 2026" for the dialog hint. */
export function odometerLine(hint: OdometerHint | undefined): string {
  if (hint?.latestOdometerKm == null) return 'No odometer reading filed for this vehicle yet.';
  const when = hint.latestOdometerAt ? ` · ${fmtSgDate(hint.latestOdometerAt)}` : '';
  return `Latest reading: ${formatKm(hint.latestOdometerKm)} km${when}`;
}

/**
 * Draft, validation and submit for the Last Servicing correction. The
 * server's above-odometer 409 lands in `conflict`; resubmitting with the
 * acknowledgement clears it.
 */
export function useCorrectServicing(vehicle: ServicingVehicle, isOpen: boolean, onClose: () => void) {
  const queryClient = useQueryClient();
  const [mileage, setMileageRaw] = useState(() => { const km = parseMileage(vehicle.lastServicingMileage); return km == null ? '' : String(km); });
  const [date, setDateRaw] = useState(() => toDateInput(vehicle.lastServicingDate));
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);

  const { data: hint } = useQuery<OdometerHint>({
    queryKey: ['fleet-servicing-odometer', vehicle.id],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/${encodeURIComponent(vehicle.id)}/servicing`);
      if (!res.ok) throw new Error('Failed to load odometer');
      return ((await res.json()) as { data: OdometerHint }).data;
    },
    enabled: isOpen,
    staleTime: 60_000,
  });

  const trimmed = reason.trim();
  const fieldError = mileageError(mileage) ?? dateError(date);
  const reasonOk = trimmed.length >= MIN_REASON && trimmed.length <= MAX_REASON;
  const canSave = !saving && !fieldError && reasonOk;

  const setMileage = (v: string) => { setConflict(null); setMileageRaw(v.replace(/\D/g, '').slice(0, MAX_KM_DIGITS)); };
  const setDate = (v: string) => { setConflict(null); setDateRaw(v); };

  const submit = async (acknowledgeAboveOdometer: boolean) => {
    setTouched(true);
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const km = Number(mileage.trim());
      const outcome = await patchServicing(vehicle.id, { lastServicingMileage: km, lastServicingDate: date, reason: trimmed, acknowledgeAboveOdometer });
      if (outcome.kind === 'conflict') { setConflict(outcome.message); return; }
      if (outcome.kind === 'error') { setConflict(null); setError(outcome.message); return; }
      toast(`Last servicing corrected · ${formatKm(km)} km · ${fmtSgDate(date)}`, 'success');
      await queryClient.invalidateQueries({ queryKey: ['fleet-listing'] });
      onClose();
    } catch (err) {
      console.error('[correct servicing] failed:', err);
      setError('Correction failed — check your connection and try again');
    } finally {
      setSaving(false);
    }
  };

  return {
    mileage, setMileage, date, setDate, reason, setReason, trimmed,
    fieldError: touched ? fieldError : null,
    saveDisabled: touched && !canSave,
    saving, error, conflict, hint, submit,
  };
}
