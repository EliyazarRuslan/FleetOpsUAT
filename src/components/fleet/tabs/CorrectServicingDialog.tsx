'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import { toast } from '@/components/ui/Toast';
import { formatKm, parseMileage } from '@/lib/mileage';
import { fmtSgDate, todaySg } from '@/lib/sgTime';
import { toDateInput } from './fleetListing.helpers';

const MIN_REASON = 10;
const MAX_REASON = 500;
const MAX_KM = 999_999;
const MAX_DIGITS = 6;

export interface ServicingVehicle {
  id: string;
  vehicleNumber: string;
  lastServicingMileage: string;
  lastServicingDate: string;
}

interface OdometerHint { latestOdometerKm: number | null; latestOdometerAt: string | null }

type CorrectResponse = {
  success: boolean;
  error?: string;
  latestOdometerKm?: number;
  data?: { lastServicingMileage: string; lastServicingDate: string };
};

type CorrectOutcome =
  | { kind: 'ok'; body: CorrectResponse }
  | { kind: 'conflict'; message: string; latestOdometerKm: number | null }
  | { kind: 'error'; message: string };

async function patchServicing(
  id: string,
  payload: { lastServicingMileage: number; lastServicingDate: string; reason: string; acknowledgeAboveOdometer?: boolean },
): Promise<CorrectOutcome> {
  const res = await fetch(`/api/fleet/${encodeURIComponent(id)}/servicing`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => null)) as CorrectResponse | null;
  if (res.status === 409) {
    return { kind: 'conflict', message: body?.error ?? 'Mileage is above the latest odometer reading.', latestOdometerKm: body?.latestOdometerKm ?? null };
  }
  if (!res.ok || !body?.success) return { kind: 'error', message: body?.error ?? `Correction failed (${res.status})` };
  return { kind: 'ok', body };
}

/** Field-level message for the typed mileage, or null when valid. */
function mileageError(input: string): string | null {
  if (!input.trim()) return 'Enter the last servicing mileage.';
  const km = input.trim() === '0' ? 0 : parseMileage(input);
  if (km == null || km > MAX_KM) return `Enter a whole number up to ${formatKm(MAX_KM)} km.`;
  return null;
}

function dateError(input: string): string | null {
  if (!input) return 'Enter the last servicing date.';
  if (input > todaySg()) return 'Last servicing date cannot be in the future.';
  return null;
}

/**
 * CCE corrects the Fleet row's Last Servicing (mileage + date) with a
 * mandatory reason. The server refuses a mileage above the latest CCR
 * odometer reading until the CCE confirms it; the dialog turns that 409 into
 * a "Confirm anyway" step rather than a dead end.
 */
export default function CorrectServicingDialog({ vehicle, isOpen, onClose }: {
  vehicle: ServicingVehicle;
  isOpen: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [mileage, setMileage] = useState(() => { const km = parseMileage(vehicle.lastServicingMileage); return km == null ? '' : String(km); });
  const [date, setDate] = useState(() => toDateInput(vehicle.lastServicingDate));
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
  const kmErr = mileageError(mileage);
  const dtErr = dateError(date);
  const reasonOk = trimmed.length >= MIN_REASON && trimmed.length <= MAX_REASON;
  const canSave = !saving && !kmErr && !dtErr && reasonOk;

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

  const odometerLine = hint?.latestOdometerKm != null
    ? `Latest reading: ${formatKm(hint.latestOdometerKm)} km${hint.latestOdometerAt ? ` · ${fmtSgDate(hint.latestOdometerAt)}` : ''}`
    : 'No odometer reading filed for this vehicle yet.';

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      size="sm"
      blockBackdropClose={trimmed.length > 0}
      header={
        <div className="min-w-0">
          <p className="text-[length:var(--text-3xs)] font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-neutral-400">Correct last servicing</p>
          <h2 className="truncate text-base font-semibold text-neutral-900">{vehicle.vehicleNumber}</h2>
        </div>
      }
    >
      <div className="space-y-4 px-6 py-5">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="label-th">Mileage (km)</span>
            <input
              aria-label="Last servicing mileage"
              value={mileage}
              inputMode="numeric"
              onChange={(e) => { setConflict(null); setMileage(e.target.value.replace(/\D/g, '').slice(0, MAX_DIGITS)); }}
              className="h-9 w-full rounded-md border border-[var(--color-warm-border)] bg-white px-3 font-mono text-sm tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label-th">Date</span>
            <input
              type="date"
              aria-label="Last servicing date"
              value={date}
              max={todaySg()}
              onChange={(e) => { setConflict(null); setDate(e.target.value); }}
              className="h-9 w-full rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-sm"
            />
          </label>
        </div>
        <p className="text-xs text-neutral-500">{odometerLine}</p>
        {touched && (kmErr || dtErr) && <p role="alert" className="text-xs text-[var(--color-danger)]">{kmErr ?? dtErr}</p>}
        <label className="flex flex-col gap-1.5">
          <span className="label-th">Reason for correction <span className="text-red-500">*</span></span>
          <textarea
            aria-label="Reason for correction"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={MAX_REASON}
            placeholder="e.g. Workshop invoice shows 116,000 km on 20 Sep — sheet carried the wrong figure."
            className="w-full resize-y rounded-md border border-[var(--color-warm-border)] bg-white p-3 text-sm"
          />
          <span className={`text-right text-2xs tabular-nums ${trimmed.length < MIN_REASON ? 'text-neutral-400' : 'text-neutral-500'}`}>
            {trimmed.length < MIN_REASON ? `${MIN_REASON - trimmed.length} more to go · ` : ''}{reason.length}/{MAX_REASON}
          </span>
        </label>
        {conflict && (
          <div role="alert" className="rounded-md border border-[var(--color-warning)]/40 bg-[var(--color-cream)] px-3 py-2 text-sm text-[var(--color-warning)]">
            {conflict}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          {conflict ? (
            <Button variant="warning" loading={saving} onClick={() => submit(true)} aria-label="Confirm anyway">Confirm anyway</Button>
          ) : (
            <Button loading={saving} disabled={touched && !canSave} onClick={() => submit(false)} aria-label="Save correction">Save</Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
