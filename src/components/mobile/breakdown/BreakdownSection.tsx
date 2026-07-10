'use client';

import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import Field from '@/components/ui/Field';
import { YesNoRadioRow } from './FormControls';
import type { BreakdownFormState, ValidationErrors } from './types';

interface SectionProps {
  state: BreakdownFormState;
  errors: ValidationErrors;
  onChange: <K extends keyof BreakdownFormState>(key: K, value: BreakdownFormState[K]) => void;
  disabled?: boolean;
  /**
   * Opens a replacement-vehicle picker (desktop SRT form passes the Assign
   * Replacement modal). When absent — e.g. the mobile runner form, whose auth
   * cannot reach the pool APIs — the plate stays manually editable.
   */
  onPickReplacement?: () => void;
}

/**
 * Section 1 — Breakdown / Accident. Mirrors the native `BreakdownSection`
 * field-for-field: activation metadata, caller details, narrative, and the
 * tri-valued replacement-needed question.
 */
export default function BreakdownSection({ state, errors, onChange, disabled, onPickReplacement }: SectionProps) {
  return (
    <div className="flex flex-col gap-3">
      <Field label="Activation Date">
        <Input
          type="date"
          value={state.activationDate}
          disabled={disabled}
          onChange={(e) => onChange('activationDate', e.target.value)}
        />
      </Field>

      <Field label="Activation Time">
        <Input
          type="time"
          value={state.activationTime}
          disabled={disabled}
          onChange={(e) => onChange('activationTime', e.target.value)}
        />
      </Field>

      <Input
        label="Call Taken By"
        required
        value={state.callTakenBy}
        error={errors.callTakenBy}
        disabled={disabled}
        onChange={(e) => onChange('callTakenBy', e.target.value)}
      />

      <Select
        label="Job Type"
        required
        value={state.jobType}
        error={errors.jobType}
        disabled={disabled}
        options={[
          { label: 'Breakdown', value: 'BREAKDOWN' },
          { label: 'Accident', value: 'ACCIDENT' },
        ]}
        onChange={(e) => onChange('jobType', e.target.value)}
      />

      <Input
        label="Vehicle Number"
        value={state.vehicleNumber}
        disabled={disabled}
        onChange={(e) => onChange('vehicleNumber', e.target.value)}
      />

      <Input
        label="Model"
        required
        value={state.model}
        error={errors.model}
        disabled={disabled}
        onChange={(e) => onChange('model', e.target.value)}
      />

      <Input
        label="Company"
        required
        value={state.company}
        error={errors.company}
        disabled={disabled}
        onChange={(e) => onChange('company', e.target.value)}
      />

      {/* Customer identity — prefilled from the assignment card; not editable by CCR/SRT. */}
      <Input
        label="Caller Name"
        value={state.callerName}
        readOnly
        disabled={disabled}
      />

      <Input
        label="Caller Phone"
        type="tel"
        value={state.callerPhone}
        readOnly
        disabled={disabled}
      />

      <Textarea
        label="Location"
        required
        rows={2}
        value={state.location}
        error={errors.location}
        disabled={disabled}
        onChange={(e) => onChange('location', e.target.value)}
      />

      <Textarea
        label="Breakdown Details"
        required
        rows={3}
        value={state.breakdownDetails}
        error={errors.breakdownDetails}
        disabled={disabled}
        onChange={(e) => onChange('breakdownDetails', e.target.value)}
      />

      <Textarea
        label="Remarks"
        required
        rows={2}
        value={state.remarks}
        error={errors.remarks}
        disabled={disabled}
        onChange={(e) => onChange('remarks', e.target.value)}
      />

      <YesNoRadioRow
        label="Replacement Needed"
        required
        value={state.replacementNeeded}
        error={errors.replacementNeeded}
        disabled={disabled}
        onChange={(v) => onChange('replacementNeeded', v)}
      />

      {/* Replacement vehicle — only when "Yes". Optional: the CCE/runner may
          answer Yes now and pick the actual vehicle later. */}
      {state.replacementNeeded === true && (
        <Field label="Replacement Vehicle">
          <div className="flex items-stretch gap-2">
            <Input
              placeholder="Not chosen yet — enter plate or pick"
              value={state.replacementVehicle}
              disabled={disabled}
              onChange={(e) => onChange('replacementVehicle', e.target.value.toUpperCase())}
              className="flex-1"
            />
            {onPickReplacement && (
              <button
                type="button"
                onClick={onPickReplacement}
                disabled={disabled}
                aria-label="Pick a replacement vehicle from the pool"
                title="Pick from Replacement Pool / Vehicle Availability"
                className="interactive shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-lg font-semibold text-charcoal hover:border-charcoal disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
              >
                +
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-neutral-400">
            Optional — leave blank if the replacement will be arranged later.
          </p>
        </Field>
      )}
    </div>
  );
}
