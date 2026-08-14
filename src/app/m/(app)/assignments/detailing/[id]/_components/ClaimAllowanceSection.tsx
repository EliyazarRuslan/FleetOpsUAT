import Input from '@/components/ui/Input';
import OvertimeFields, { type OvertimeField } from '@/components/mobile/OvertimeFields';
import { cn } from '@/lib/utils';
import CollapsibleSection from './CollapsibleSection';
import { NUM_DETAIL_OPTIONS } from './constants';
import type { FormState, SetField } from './types';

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
}: ClaimAllowanceSectionProps) {
  const tiers = MAJOR_CLAIM_TIERS.filter((t) => showSrtTier || !t.srtOnly);

  /** Select one tier (or none) — the others are always cleared, so the trip
   *  allowance can never sum two tiers. Clears ALL tiers (hidden $32
   *  included) so a stale draft value can't linger invisibly. */
  const selectTier = (picked: MajorClaimKey | null): void => {
    for (const { key } of MAJOR_CLAIM_TIERS) set(key, key === picked);
  };

  return (
    <>
      <CollapsibleSection title="Claim / Allowance">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="numberOfDetail" className="label-th">No. of Detail ($2)</label>
            <select
              id="numberOfDetail"
              value={form.numberOfDetail}
              onChange={(e) => set('numberOfDetail', e.target.value)}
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
          </div>

          {/* Derived, never typed: $2 per detail by default; any checked
              major-job claim REPLACES the default with the sum of the
              checked tiers (business rule 2026-07-30). */}
          <Input
            label="Total Trip Allowance ($)"
            inputSize="lg"
            type="number"
            inputMode="numeric"
            value={form.totalTripAllowance}
            readOnly
            aria-label="Total trip allowance, calculated automatically"
            title="Calculated automatically — checked major job claims replace the default"
            hint="Auto-calculated"
          />
        </div>

        {/* Major Job Claim — ONE tier at most. Picking a tier replaces the
            default trip allowance with that amount; picking another switches,
            and tapping the selected one clears back to the per-detail default. */}
        <fieldset disabled={locked} className="border-0 p-0 m-0">
          <legend className="label-th mb-2">Additional Major Job Claim</legend>
          <div className="flex gap-6">
            {tiers.map(({ key, label }) => (
              <label
                key={key}
                className={cn(
                  'flex items-center gap-2 select-none',
                  locked ? 'cursor-default' : 'cursor-pointer',
                )}
              >
                <input
                  type="radio"
                  name="majorJobClaim"
                  checked={form[key]}
                  // Radios don't fire onChange when re-selecting the active
                  // option, so the clear-by-tapping-again path lives in onClick.
                  onClick={() => selectTier(form[key] ? null : key)}
                  onChange={() => {}}
                  disabled={locked}
                  className={cn(
                    'size-5 border-neutral-300 text-[var(--color-primary)]',
                    'focus:ring-2 focus:ring-[var(--color-primary)] focus:ring-offset-1',
                  )}
                />
                <span className="text-sm font-medium text-neutral-700">{label}</span>
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-neutral-400">
            Pick one tier. Tap it again to clear.
          </p>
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
    </CollapsibleSection>
    </>
  );
}
