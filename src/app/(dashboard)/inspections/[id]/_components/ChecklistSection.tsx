'use client';

import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StarRating from '@/components/inspection/StarRating';
import { fuelLevelOptions, smellOptions, type InspectionData } from './types';

// --- Section: Checklist ---

function PassFailToggle({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string | null;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-neutral-100 last:border-0">
      <span className="text-sm font-semibold text-neutral-700">{label}</span>
      <div className="flex gap-2" role="group" aria-label={`${label} pass or fail`}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('pass')}
          aria-pressed={value === 'pass'}
          // flat-allow: pass/fail toggle button
          className={`dashboard-touch inline-flex items-center gap-1.5 px-4 py-2 text-sm rounded-md font-bold transition-colors touch-manipulation border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
            value === 'pass'
              ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)] ring-2 ring-[var(--status-success-border)]'
              : 'bg-neutral-100 text-neutral-500 border-neutral-200 hover:bg-neutral-200'
          } disabled:cursor-not-allowed disabled:text-disabled-fg`}
        >
          <svg className="size-4 shrink-0" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
          Pass
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('fail')}
          aria-pressed={value === 'fail'}
          // flat-allow: pass/fail toggle button
          className={`dashboard-touch inline-flex items-center gap-1.5 px-4 py-2 text-sm rounded-md font-bold transition-colors touch-manipulation border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
            value === 'fail'
              ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border-[var(--status-danger-border)] ring-2 ring-[var(--status-danger-border)]'
              : 'bg-neutral-100 text-neutral-500 border-neutral-200 hover:bg-neutral-200'
          } disabled:cursor-not-allowed disabled:text-disabled-fg`}
        >
          <svg className="size-4 shrink-0" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
          Fail
        </button>
      </div>
    </div>
  );
}

export default function ChecklistSection({
  data,
  isEditable,
  updateField,
}: {
  data: InspectionData;
  isEditable: boolean;
  updateField: <K extends keyof InspectionData>(field: K, value: InspectionData[K]) => void;
}) {
  return (
    <div>
      <section className="flat-section">
        <h2 className="section-title mb-3">Condition checks</h2>
        <div className="divide-y divide-[var(--color-warm-border)]">
          <PassFailToggle
            label="Exterior Condition"
            value={data.exterior_condition}
            onChange={(v) => updateField('exterior_condition', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Interior Condition"
            value={data.interior_condition}
            onChange={(v) => updateField('interior_condition', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Functionality Check"
            value={data.functionality_check}
            onChange={(v) => updateField('functionality_check', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Tire Condition"
            value={data.tire_condition}
            onChange={(v) => updateField('tire_condition', v)}
            disabled={!isEditable}
          />
          <PassFailToggle
            label="Safety Equipment"
            value={data.safety_equipment}
            onChange={(v) => updateField('safety_equipment', v)}
            disabled={!isEditable}
          />
        </div>
      </section>

      <section className="flat-section">
        <h2 className="section-title mb-3">Cleanliness &amp; other</h2>
        <div className="space-y-5">
          <StarRating
            label="Cleanliness interior"
            value={data.cleanliness_interior || 0}
            onChange={(v) => updateField('cleanliness_interior', v)}
            disabled={!isEditable}
          />
          <StarRating
            label="Cleanliness exterior"
            value={data.cleanliness_exterior || 0}
            onChange={(v) => updateField('cleanliness_exterior', v)}
            disabled={!isEditable}
          />
          <Select
            label="Smell"
            value={data.smell_condition || 'none'}
            onChange={(e) => updateField('smell_condition', e.target.value)}
            options={smellOptions}
            disabled={!isEditable}
          />
          <Select
            label="Fuel Level"
            value={data.fuel_level || ''}
            onChange={(e) => updateField('fuel_level', e.target.value)}
            options={fuelLevelOptions}
            placeholder="Select fuel level"
            disabled={!isEditable}
          />
          <Input
            label="Mileage Reading"
            type="number"
            value={data.mileage_reading ?? ''}
            onChange={(e) =>
              updateField('mileage_reading', e.target.value ? Number(e.target.value) : null)
            }
            placeholder="Enter odometer reading"
            disabled={!isEditable}
          />
        </div>
      </section>
    </div>
  );
}
