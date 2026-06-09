'use client';

import Input from '@/components/ui/Input';
import Field from '@/components/ui/Field';
import { CheckboxRow } from './FormControls';
import type { BreakdownFormState } from './types';

interface SectionProps {
  state: BreakdownFormState;
  onChange: <K extends keyof BreakdownFormState>(key: K, value: BreakdownFormState[K]) => void;
  disabled?: boolean;
}

/**
 * Section 3 — Service Info. Mirrors the native `ServiceInfoSection`:
 * registration date, key-press / ownership checkboxes, servicing mileage, OBU
 * device metadata, and the VEP / no-replacement-clause flags.
 */
export default function ServiceInfoSection({ state, onChange, disabled }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <Field label="Registration Date">
        <Input
          type="date"
          value={state.regDate}
          disabled={disabled}
          onChange={(e) => onChange('regDate', e.target.value)}
        />
      </Field>

      <CheckboxRow
        label="Key Press — Remote Only"
        checked={state.keyPressRemoteOnly}
        disabled={disabled}
        onChange={(v) => onChange('keyPressRemoteOnly', v)}
      />
      <CheckboxRow
        label="Key Press — Manual Key Only"
        checked={state.keyPressManualOnly}
        disabled={disabled}
        onChange={(v) => onChange('keyPressManualOnly', v)}
      />
      <CheckboxRow
        label="CCE Customer"
        checked={state.cceCustomer}
        disabled={disabled}
        onChange={(v) => onChange('cceCustomer', v)}
      />
      <CheckboxRow
        label="DFS / FMP"
        checked={state.dfsFmp}
        disabled={disabled}
        onChange={(v) => onChange('dfsFmp', v)}
      />

      <Input
        label="Next Servicing Mileage"
        type="number"
        inputMode="numeric"
        value={state.nextServicingMileage}
        disabled={disabled}
        // Digits only — mirrors native `onNextServicingMileageChange` filter.
        onChange={(e) => onChange('nextServicingMileage', e.target.value.replace(/\D/g, ''))}
      />

      <Input
        label="OBU Install By"
        value={state.obuInstallBy}
        disabled={disabled}
        onChange={(e) => onChange('obuInstallBy', e.target.value)}
      />
      <Input
        label="OBU Number"
        value={state.obuNumber}
        disabled={disabled}
        onChange={(e) => onChange('obuNumber', e.target.value)}
      />

      <CheckboxRow
        label="VEP"
        checked={state.vep}
        disabled={disabled}
        onChange={(v) => onChange('vep', v)}
      />
      <CheckboxRow
        label="No Replacement Clause — C&D Termination"
        checked={state.noReplClause}
        disabled={disabled}
        onChange={(v) => onChange('noReplClause', v)}
      />
    </div>
  );
}
