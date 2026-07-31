import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import CollapsibleSection from './CollapsibleSection';
import { NUM_DETAIL_OPTIONS } from './constants';
import type { FormState, SetField } from './types';

interface ClaimAllowanceSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
}

/** The three claim tiers, in display order. At most one may be selected. */
const MAJOR_CLAIM_TIERS = [
  { key: 'claim12' as const, label: '$12' },
  { key: 'claim25' as const, label: '$25' },
  { key: 'claim40' as const, label: '$40' },
];

type MajorClaimKey = (typeof MAJOR_CLAIM_TIERS)[number]['key'];

export default function ClaimAllowanceSection({ form, set, locked }: ClaimAllowanceSectionProps) {
  /** Select one tier (or none) — the others are always cleared, so the trip
   *  allowance can never sum two tiers. */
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
                'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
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
            {MAJOR_CLAIM_TIERS.map(({ key, label }) => (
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
      </div>
    </CollapsibleSection>
    </>
  );
}
