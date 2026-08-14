'use client';

import OvertimeFields, { type OvertimeField } from '@/components/mobile/OvertimeFields';
import type { BreakdownFormState, ValidationErrors } from './types';

interface OvertimeSectionProps {
  state: BreakdownFormState;
  onChange: <K extends keyof BreakdownFormState>(key: K, value: BreakdownFormState[K]) => void;
  errors: ValidationErrors;
  disabled?: boolean;
}

/** Overtime field key → the BreakdownFormState key it writes. */
const OVERTIME_KEYS: Record<OvertimeField, keyof BreakdownFormState> = {
  start: 'overtimeStart',
  end: 'overtimeEnd',
  reason: 'overtimeReason',
};

/**
 * Overtime block on the Recovery/SRT report — the shared
 * {@link OvertimeFields} plus its card shell. Unlike its sibling sections
 * (which render bare fields into a card the page owns) this one carries its
 * own card, because the fields' legend already titles the block.
 */
export default function OvertimeSection({
  state,
  onChange,
  errors,
  disabled,
}: OvertimeSectionProps) {
  return (
    <section className="card flex flex-col gap-3 p-4">
      <OvertimeFields
        start={state.overtimeStart}
        end={state.overtimeEnd}
        reason={state.overtimeReason}
        onChange={(field, value) => onChange(OVERTIME_KEYS[field], value)}
        disabled={disabled}
        error={errors.overtimeStart}
        legendClassName="label-section text-neutral-600"
      />
    </section>
  );
}
