import { useState } from 'react';
import Input from '@/components/ui/Input';
import OvertimeFields, { type OvertimeField } from '@/components/mobile/OvertimeFields';
import { cn } from '@/lib/utils';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import DetailReasonSheet from './DetailReasonSheet';
import { NUM_DETAIL_OPTIONS } from './constants';
import type { FormState, SetField } from './types';
import {
  earlyJobHint,
  earlyJobLock,
  effectiveClaims,
  eligibilityHint,
  tierAvailability,
  type ClaimEligibilityState,
} from '../_lib/claimEligibility';
import EarlyJobHeldNote from './EarlyJobHeldNote';

interface ClaimAllowanceSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  /** Offer the SRT-only $32 tier — Recovery/Breakdown (CRSR) jobs only;
   *  CCRs on detailing jobs never see it. */
  showSrtTier?: boolean;
  /** Inline message for a half-filled overtime start/end pair. */
  overtimeError?: string;
  /** Server verdict on which $12/$25/$40 tier this visit may claim. */
  eligibility: ClaimEligibilityState;
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
}

/** Overtime field key → the FormState key it writes. */
const OVERTIME_KEYS: Record<OvertimeField, keyof FormState> = {
  start: 'overtimeStart',
  end: 'overtimeEnd',
  reason: 'overtimeReason',
};

/** Every claim tier, in display order. At most one may be selected. $32 is
 *  SRT-only — filtered out unless the form is a Recoveries Form. */
const MAJOR_CLAIM_TIERS = [
  { key: 'claim12' as const, label: '$12', srtOnly: false },
  { key: 'claim25' as const, label: '$25', srtOnly: false },
  { key: 'claim32' as const, label: '$32', srtOnly: true },
  { key: 'claim40' as const, label: '$40', srtOnly: false },
];

type MajorClaimKey = (typeof MAJOR_CLAIM_TIERS)[number]['key'];

export default function ClaimAllowanceSection({
  form,
  set,
  locked,
  showSrtTier = false,
  overtimeError,
  eligibility,
  view,
}: ClaimAllowanceSectionProps) {
  const tiers = MAJOR_CLAIM_TIERS.filter((t) => showSrtTier || !t.srtOnly);
  // What will be filed: a drafted tier the visit no longer qualifies for
  // shows unticked, with the total to match (a read-only form shows as filed).
  // Early Job: the $25 shows ticked and locked from assignment, even on a
  // not-yet-started (read-only) form (D7).
  const earlyLocked = earlyJobLock(eligibility);
  const shown = earlyLocked || !locked ? effectiveClaims(form, eligibility) : form;
  const held = eligibility.earlyJob?.state === 'LATE' ? eligibility.earlyJob : null;
  const hint = (earlyLocked ? earlyJobHint(eligibility.earlyJob) : null) ?? (locked ? null : eligibilityHint(eligibility));

  /** Select one tier (or none) — the others are always cleared, so the trip
   *  allowance can never sum two tiers. Clears ALL tiers (hidden $32
   *  included) so a stale draft value can't linger invisibly. */
  const selectTier = (picked: MajorClaimKey | null): void => {
    for (const { key } of MAJOR_CLAIM_TIERS) set(key, key === picked);
  };

  // No. of Detail above 1 needs a reason for the approver. The count the CCR
  // picked waits here until the sheet is saved; cancelling leaves the form's
  // value untouched. `null` = sheet closed.
  const [pendingCount, setPendingCount] = useState<string | null>(null);
  const hasReason = form.detailReason.trim().length > 0;

  const changeDetailCount = (value: string): void => {
    const count = parseInt(value, 10) || 1;
    if (count <= 1) {
      set('numberOfDetail', '1');
      set('detailReason', '');
      return;
    }
    if (hasReason) {
      set('numberOfDetail', value);
      return;
    }
    setPendingCount(value);
  };

  const saveDetailReason = (reason: string): void => {
    set('numberOfDetail', pendingCount ?? form.numberOfDetail);
    set('detailReason', reason);
    setPendingCount(null);
  };

  return (
    <>
      <DetailingFormSection id="claim" view={view}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="numberOfDetail" className="label-th">No. of Detail ($2)</label>
            <select
              id="numberOfDetail"
              value={form.numberOfDetail}
              onChange={(e) => changeDetailCount(e.target.value)}
              disabled={locked}
              className={cn(
                'h-11 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                'appearance-none transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                locked && 'bg-neutral-50 text-neutral-600',
              )}
            >
              {NUM_DETAIL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            {hasReason && (
              <p className="text-mobile-label text-neutral-600">
                Reason: &ldquo;{form.detailReason}&rdquo;
                {!locked && (
                  <>
                    {' '}
                    <button
                      type="button"
                      onClick={() => setPendingCount(form.numberOfDetail)}
                      className="font-semibold text-[var(--color-primary-dark)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:underline"
                    >
                      Edit
                    </button>
                  </>
                )}
              </p>
            )}
          </div>

          {/* Derived, never typed: $2 per detail PLUS the checked major-job
              claim tier (business rule 2026-08-18 — the claim ADDS on top). */}
          <Input
            label="Total Trip Allowance ($)"
            inputSize="lg"
            type="number"
            inputMode="numeric"
            value={shown.totalTripAllowance}
            readOnly
            aria-label="Total trip allowance, calculated automatically"
            title="Calculated automatically — per-detail total plus the checked major job claim"
            hint="Auto-calculated"
          />
        </div>

        {/* Major Job Claim — ONE tier at most. The picked tier ADDS to the
            per-detail trip allowance; picking another switches, and tapping
            the selected one clears back to the per-detail total alone. */}
        <fieldset disabled={locked} className="border-0 p-0 m-0">
          <legend className="label-th mb-2">Additional Major Job Claim</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {tiers.map(({ key, label }) => {
              const earlyRow = earlyLocked && key === 'claim25';
              // A read-only form shows what was filed — no eligibility overlay.
              const { enabled } = earlyRow || (locked && !earlyLocked) ? { enabled: true } : tierAvailability(key, eligibility);
              const eligible = !locked && !earlyLocked && enabled && key !== 'claim32';
              const disabled = locked || earlyLocked || !enabled;
              return (
              <label
                key={key}
                className={cn(
                  'flex items-center gap-2 select-none transition-opacity',
                  disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                  !enabled && 'opacity-40',
                )}
              >
                <input
                  type="radio"
                  name="majorJobClaim"
                  checked={shown[key]}
                  // Radios don't fire onChange when re-selecting the active
                  // option, so the clear-by-tapping-again path lives in onClick.
                  onClick={() => selectTier(shown[key] ? null : key)}
                  onChange={() => {}}
                  disabled={disabled}
                  className={cn(
                    'size-5 border-neutral-300 text-[var(--color-primary)]',
                    'focus:ring-2 focus:ring-[var(--color-primary)] focus:ring-offset-1',
                  )}
                />
                <span className="text-sm font-medium text-neutral-700">{label}</span>
                {eligible && (
                  <span className="rounded-sm bg-[var(--color-primary-50)] px-1.5 py-0.5 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-dark)]">
                    Eligible
                  </span>
                )}
                {earlyRow && (
                  <span className="rounded-sm bg-[var(--color-primary-50)] px-1.5 py-0.5 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-dark)]">
                    Early Job (set by office)
                  </span>
                )}
              </label>
              );
            })}
          </div>
          {held && <EarlyJobHeldNote view={held} />}
          {hint && (
            <p className="mt-1.5 text-mobile-label text-neutral-500" aria-live="polite">{hint}</p>
          )}
        </fieldset>

        <OvertimeFields
          start={form.overtimeStart}
          end={form.overtimeEnd}
          reason={form.overtimeReason}
          onChange={(field, value) => set(OVERTIME_KEYS[field], value)}
          disabled={locked}
          error={overtimeError}
        />
      </div>
    </DetailingFormSection>
      {pendingCount !== null && (
        <DetailReasonSheet
          open
          count={parseInt(pendingCount, 10) || 1}
          initial={form.detailReason}
          onCancel={() => setPendingCount(null)}
          onSave={saveDetailReason}
        />
      )}
    </>
  );
}
