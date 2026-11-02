'use client';

import type { Candidate, CoverMode } from './types';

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
        <label className="flex items-center gap-1.5 text-xs text-[var(--status-warning-fg)]">
          {roots} goes to
          <select
            value={releasedStatus}
            onChange={(e) => onReleasedStatus(e.target.value)}
            className="h-7 rounded-md border border-[var(--status-warning-border)] bg-surface-raised px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
          >
            <option value="Workshop">Workshop</option>
            <option value="Available">Available</option>
            <option value="Pending QC">Pending QC</option>
          </select>
        </label>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="interactive rounded-md border border-neutral-200 bg-surface-raised px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="interactive rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
        >
          {busy ? 'Assigning…' : 'Confirm'}
        </button>
      </div>
    </div>
  );
}

