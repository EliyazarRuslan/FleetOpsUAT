'use client';

import Input from '@/components/ui/Input';
import OvertimeFields from '@/components/mobile/OvertimeFields';
import type { ClaimState, SetClaimField } from './types';

const TIERS = [
  { key: 'claim12', label: '$12' },
  { key: 'claim25', label: '$25' },
  { key: 'claim32', label: '$32' },
  { key: 'claim40', label: '$40' },
] as const;

/** Sub-heading inside the optional extras section. */
function SubHeading({ title }: { title: string }) {
  return <h4 className="mt-5 mb-2 text-mobile-label font-semibold text-neutral-600 first:mt-0">{title}</h4>;
}

/**
 * SCHEDULE + CLAIM/ALLOWANCE + OVERTIME — Recovery Form parity on the New
 * Recovery Job capture. Everything here pre-fills the Recovery Form via the
 * job's mobile draft; the claim itself is still raised at report submit.
 */
export default function ScheduleClaimSection({
  claim,
  setClaim,
}: {
  claim: ClaimState;
  setClaim: SetClaimField;
}) {
  const toggleTier = (key: (typeof TIERS)[number]['key']) => {
    const currentlyOn = claim[key];
    // ONE tier at most — picking another switches; tapping the picked one clears.
    setClaim('claim12', false);
    setClaim('claim25', false);
    setClaim('claim32', false);
    setClaim('claim40', false);
    if (!currentlyOn) setClaim(key, true);
  };

  return (
    <>
      <SubHeading title="Schedule" />
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="Detail Date"
          inputSize="lg"
          type="date"
          value={claim.detailDate}
          onChange={(e) => setClaim('detailDate', e.target.value)}
        />
        <Input
          label="Start Time"
          inputSize="lg"
          type="time"
          value={claim.startTime}
          onChange={(e) => setClaim('startTime', e.target.value)}
        />
      </div>
      <div className="mt-4">
        <Input label="Time Slot" inputSize="lg" value="Breakdown" readOnly aria-label="Time slot, fixed to Breakdown" />
      </div>

      <SubHeading title="Claim / Allowance" />
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="No. of Detail ($2)"
          inputSize="lg"
          type="number"
          inputMode="numeric"
          min={1}
          max={20}
          value={claim.numberOfDetail}
          onChange={(e) => setClaim('numberOfDetail', e.target.value)}
        />
        <Input
          label="Total Trip Allowance ($)"
          inputSize="lg"
          type="number"
          value={claim.totalTripAllowance}
          readOnly
          aria-label="Total trip allowance, calculated automatically"
          hint="Auto-calculated"
        />
      </div>
      <fieldset className="m-0 mt-4 border-0 p-0">
        <legend className="mb-2 block text-xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
          Additional Major Job Claim
        </legend>
        <div className="flex gap-6">
          {TIERS.map((t) => (
            <label key={t.key} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="major-claim-tier"
                checked={claim[t.key]}
                onClick={() => toggleTier(t.key)}
                onChange={() => {}}
                className="size-5 accent-[var(--color-primary)]"
              />
              {t.label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-neutral-400">Pick one tier. Tap it again to clear.</p>
      </fieldset>

      <SubHeading title="Overtime" />
      <OvertimeFields
        start={claim.overtimeStart}
        end={claim.overtimeEnd}
        reason={claim.overtimeReason}
        onChange={(key, value) => {
          if (key === 'start') setClaim('overtimeStart', value);
          else if (key === 'end') setClaim('overtimeEnd', value);
          else setClaim('overtimeReason', value);
        }}
      />
    </>
  );
}
