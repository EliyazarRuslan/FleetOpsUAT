'use client';

import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { RELEASED_STATUS_OPTIONS, type Candidate, type CoverMode } from './types';

/**
 * Second step for a candidate that is already out on cover: VEH12 covers
 * Veh 1 — does it ALSO cover Veh 2 (the default: the customer keeps their
 * spare while both contract vehicles are in) or MOVE to Veh 2 (Veh 1 is
 * released)?
 */
export default function ExtendCoverPanel({
  candidate,
  target,
  coverMode,
  onCoverMode,
  releasedStatus,
  onReleasedStatus,
  onConfirm,
  onCancel,
  busy,
}: {
  candidate: Candidate;
  target: string;
  coverMode: CoverMode;
  onCoverMode: (m: CoverMode) => void;
  releasedStatus: string;
  onReleasedStatus: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const roots = (candidate.coverLoad?.roots ?? []).map((r) => r.rootVehicle).join(', ');
  const plate = candidate.vehicle ?? '';
  return (
    <div className="space-y-3 px-5 py-4">
      <p className="text-sm font-semibold text-ink">{plate} currently covers {roots}.</p>
      <fieldset className="space-y-2">
        <legend className="sr-only">How should {plate} be assigned?</legend>
        <label className="flex items-start gap-2 text-xs text-ink">
          <input type="radio" name="cover-mode" value="extend" checked={coverMode === 'extend'} onChange={() => onCoverMode('extend')} className="mt-0.5" />
          <span><span className="font-semibold">Also cover {target}</span> — keeps covering {roots}.</span>
        </label>
        <label className="flex items-start gap-2 text-xs text-ink">
          <input type="radio" name="cover-mode" value="swap" checked={coverMode === 'swap'} onChange={() => onCoverMode('swap')} className="mt-0.5" />
          <span><span className="font-semibold">Move to {target}</span> — releases {roots}.</span>
        </label>
      </fieldset>
      {coverMode === 'swap' && (
        <div className="flex items-center gap-1.5 text-xs text-[var(--status-warning-fg)]">
          <span>{roots} goes to</span>
          <Select
            aria-label={`${roots} goes to`}
            selectSize="compact"
            value={releasedStatus}
            onChange={(e) => onReleasedStatus(e.target.value)}
            options={RELEASED_STATUS_OPTIONS}
          />
        </div>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="command" size="sm" onClick={onCancel} disabled={busy}>Back</Button>
        <Button type="button" size="sm" onClick={onConfirm} loading={busy} disabled={busy}>Confirm</Button>
      </div>
    </div>
  );
}
