'use client';

import Input from '@/components/ui/Input';
import type { BreakdownFormState } from './types';

interface SectionProps {
  state: BreakdownFormState;
  onChange: <K extends keyof BreakdownFormState>(key: K, value: BreakdownFormState[K]) => void;
  disabled?: boolean;
}

/**
 * Section 2 — Workshop Information. Mirrors the native `WorkshopSection`: all
 * four fields are optional post-dispatch logistics.
 */
export default function WorkshopSection({ state, onChange, disabled }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <Input
        label="Workshop"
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
