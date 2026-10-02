'use client';

import Input from '@/components/ui/Input';
import { breakdownFieldRequired, type BreakdownFormState, type ValidationErrors } from './types';
import type { FormRules } from '@/lib/formRules/catalog';

interface SectionProps {
  state: BreakdownFormState;
  errors?: ValidationErrors;
  /** Effective required-field rules — Workshop / Towing Vendor can be made mandatory. */
  rules?: FormRules;
  onChange: <K extends keyof BreakdownFormState>(key: K, value: BreakdownFormState[K]) => void;
  disabled?: boolean;
}

/**
 * Section 2 — Workshop Information. Mirrors the native `WorkshopSection`: all
 * four fields are optional post-dispatch logistics.
 */
export default function WorkshopSection({ state, errors = {}, rules, onChange, disabled }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <Input
        label="Workshop"
        required={breakdownFieldRequired(rules, 'workshop')}
        error={errors.workshop}
        value={state.workshop}
        disabled={disabled}
        onChange={(e) => onChange('workshop', e.target.value)}
      />
      <Input
        label="Accident To"
        value={state.accidentTo}
        disabled={disabled}
        onChange={(e) => onChange('accidentTo', e.target.value)}
      />
      <Input
        label="Towing Vendor"
        required={breakdownFieldRequired(rules, 'towingVendor')}
        error={errors.towingVendor}
        value={state.towingVendor}
        disabled={disabled}
        onChange={(e) => onChange('towingVendor', e.target.value)}
      />
      <Input
        label="Tow Phone"
        type="tel"
        inputMode="tel"
        value={state.towPhone}
        disabled={disabled}
        onChange={(e) => onChange('towPhone', e.target.value)}
      />
    </div>
  );
}
